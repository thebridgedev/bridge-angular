import { afterNextRender, ChangeDetectionStrategy, Component, computed, effect, ElementRef, inject, Injector, input, model, signal, untracked, viewChild } from '@angular/core';
import { DomSanitizer, type SafeUrl } from '@angular/platform-browser';
import { useTranslator, type BridgeMessages } from '@nebulr-group/bridge-angular/internal/core';
import { browserLanguages, countryRows, displayPhone, filterCountries, guessCountry, readPhone, typing, type Country, type CountryRow } from './phone';

/**
 * A phone number field with a country picker: the country's flag and calling code next to the number. Clicking the
 * flag opens every country with a search box (by name, English name, country code or calling code such as "+44").
 *
 * - The country to start on is guessed from the browser's language and region settings only. No location is ever
 *   asked for or looked up; with no region in the settings, no country is shown until the person picks one.
 * - The number is typed the way the person is used to, with or without a leading 0. `value` is the full international
 *   number (`+46701234567`); pasting a number that starts with "+" switches the flag by itself.
 * - A number that cannot exist for the chosen country is flagged (`invalid`) so the form can stop before any code is
 *   sent. An empty field is not invalid.
 * - Flags are images (SVG), so they show on every system, Windows included. They load only when the picker is used.
 *
 * Enter in the search box chooses the first match and never submits the form around it. `[(value)]` and `[(invalid)]`.
 */
@Component({
	selector: 'bridge-phone-input',
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: { '(window:click)': 'outside($event)' },
	template: `
		<div class="bridge-phone" #root data-bridge-phone [attr.data-invalid]="problem() || (invalid() && touched()) ? 'true' : null">
			<div class="bridge-phone-field">
				<button
					type="button"
					class="bridge-phone-country"
					[attr.data-bridge-phone-country]="country() ?? ''"
					aria-haspopup="listbox"
					[attr.aria-expanded]="open()"
					[attr.aria-label]="t()('phone.country') + ': ' + currentName()"
					[disabled]="disabled()"
					(click)="toggle()"
				>
					@if (flagSrc(country()); as src) {<img class="bridge-phone-flag" [src]="src" alt="" width="20" height="14" />} @else {<span class="bridge-phone-flag bridge-phone-flag-none" aria-hidden="true"></span>}
					<span class="bridge-phone-dial">{{ dial() === '' ? '' : '+' + dial() }}</span>
				</button>
				<input
					[attr.id]="id()"
					[attr.name]="name() ?? null"
					type="tel"
					inputmode="tel"
					[attr.autocomplete]="autocomplete()"
					[value]="text()"
					[disabled]="disabled()"
					(input)="onInput($any($event.currentTarget).value)"
					(blur)="onBlur()"
					[attr.aria-invalid]="problem() || (invalid() && touched()) ? 'true' : null"
					[attr.aria-describedby]="problem() ? id() + '-problem' : invalid() && touched() ? id() + '-invalid' : null"
				/>
			</div>
			@if (open()) {
				<div class="bridge-phone-picker" data-bridge-phone-picker>
					<input
						#searchBox
						type="search"
						class="bridge-phone-search"
						data-bridge-phone-search
						[attr.placeholder]="t()('phone.search')"
						[attr.aria-label]="t()('phone.search')"
						autocomplete="off"
						[value]="query()"
						(input)="query.set($any($event.currentTarget).value); active.set(0)"
						(keydown)="onSearchKey($event)"
					/>
					<ul class="bridge-phone-list" role="listbox" [attr.aria-label]="t()('phone.country')">
						@for (row of shown(); track row.code; let index = $index) {
							<li role="option" [attr.aria-selected]="row.code === country()" [attr.data-active]="index === active() ? 'true' : null" [attr.data-bridge-phone-option]="index">
								<button type="button" tabindex="-1" (click)="choose(row)">
									@if (flagSrc(row.code); as src) {<img class="bridge-phone-flag" [src]="src" alt="" width="20" height="14" loading="lazy" />} @else {<span class="bridge-phone-flag bridge-phone-flag-none" aria-hidden="true"></span>}
									<span class="bridge-phone-name">{{ row.name }}</span>
									<span class="bridge-phone-dial">+{{ row.dial }}</span>
								</button>
							</li>
						} @empty {
							<li class="bridge-phone-empty">{{ t()('phone.noResults') }}</li>
						}
					</ul>
				</div>
			}
			@if (problem()) {<p class="bridge-field-error" [attr.id]="id() + '-problem'" role="alert" [attr.data-bridge-field-error]="name() ?? 'phone'">{{ problem() }}</p>
			} @else if (invalid() && touched()) {<p class="bridge-phone-error" [attr.id]="id() + '-invalid'" role="alert" data-bridge-phone-error>{{ t()('phone.invalid') }}</p>}
		</div>
	`,
})
export class PhoneInput {
	readonly id = input('bridge-phone');
	/** The full international number, or the text as typed while it is not one yet. */
	readonly value = model('');
	/** True while the field holds a number that cannot exist for the chosen country. */
	readonly invalid = model(false);
	readonly disabled = input(false);
	readonly autocomplete = input<string>('tel-national');
	/** The country to start on, instead of the browser's own settings. */
	readonly defaultCountry = input<Country | null | undefined>(undefined);
	readonly messages = input<BridgeMessages | undefined>(undefined);
	/** The field's name in its form, so the form can move the cursor to it (TBP-1085). */
	readonly name = input<string | undefined>(undefined);
	/** The form's own message for this field (e.g. "Enter your phone number."), said under it in place of the field's own. */
	readonly problem = input<string | null | undefined>(null);

	protected readonly t = useTranslator(() => this.messages());
	private readonly locale = typeof navigator === 'undefined' ? 'en' : (browserLanguages()[0] ?? 'en');
	private readonly sanitizer = inject(DomSanitizer);
	private readonly injector = inject(Injector);
	private readonly root = viewChild<ElementRef<HTMLDivElement>>('root');
	private readonly searchBox = viewChild<ElementRef<HTMLInputElement>>('searchBox');

	protected readonly country = signal<Country | null>(null);
	protected readonly text = signal('');
	protected readonly open = signal(false);
	protected readonly query = signal('');
	protected readonly active = signal(0);
	protected readonly touched = signal(false);
	private readonly flags = signal<Readonly<Record<string, string>> | null>(null);
	private emitted: string | null = null;

	private readonly rows: CountryRow[] = countryRows(this.locale);
	protected readonly shown = computed(() => filterCountries(this.rows, this.query()));
	protected readonly dial = computed(() => {
		const country = this.country();
		return country === null ? '' : (this.rows.find((row) => row.code === country)?.dial ?? '');
	});
	protected readonly currentName = computed(() => {
		const country = this.country();
		return country === null ? this.t()('phone.country') : (this.rows.find((row) => row.code === country)?.name ?? country);
	});

	/** The country to start on: the app's choice, else the browser's language and region, else none. */
	private startCountry(): Country | null {
		const given = this.defaultCountry();
		return given === undefined ? guessCountry(browserLanguages()) : given;
	}

	constructor() {
		void this.loadFlags();
		// The first value, and a value set from outside later (a profile that finished loading), replace what is shown,
		// unless it is what was just typed.
		effect(() => {
			const incoming = this.value();
			untracked(() => {
				if (incoming === this.emitted) return;
				const first = this.emitted === null;
				this.emitted = incoming;
				const shownNow = displayPhone(incoming, first ? this.startCountry() : (this.country() ?? this.startCountry()));
				this.country.set(first ? shownNow.country : (shownNow.country ?? this.country()));
				this.text.set(shownNow.text);
				if (!first) this.invalid.set(false);
			});
		});
		effect(() => {
			// Keep the highlighted country in view.
			const active = this.active();
			if (this.open() && active >= 0) this.root()?.nativeElement.querySelector(`[data-bridge-phone-option="${active}"]`)?.scrollIntoView?.({ block: 'nearest' });
		});
	}

	/** The flag as an image the page can show: the SVG text as a data address (trusted: the flags are this package's). */
	protected flagSrc(code: string | null): SafeUrl | null {
		const svg = code === null ? undefined : this.flags()?.[code];
		return svg === undefined ? null : this.sanitizer.bypassSecurityTrustUrl(`data:image/svg+xml;utf8,${encodeURIComponent(svg)}`);
	}

	/** Loads the flags once, when something first needs to show one. */
	private async loadFlags(): Promise<void> {
		if (this.flags() !== null) return;
		try {
			this.flags.set((await import('country-flag-icons/string/3x2')) as unknown as Record<string, string>);
		} catch {
			// Without flags the picker still works, by calling code and name.
		}
	}

	private emit(): void {
		const reading = readPhone(this.text(), this.country());
		this.emitted = reading.value;
		this.value.set(reading.value);
		this.invalid.set(!reading.empty && !reading.possible);
		if (reading.country !== this.country()) this.country.set(reading.country);
	}

	protected onInput(raw: string): void {
		this.touched.set(true);
		const country = this.country();
		// A "+" number names its own country: the flag follows as it is typed or pasted.
		this.text.set(raw.trim().startsWith('+') || country !== null ? typing(raw, raw.trim().startsWith('+') ? null : country) : raw);
		this.emit();
	}

	protected onBlur(): void {
		this.touched.set(true);
		const value = this.value();
		const shownNow = displayPhone(value, this.country());
		if (value.startsWith('+') && !this.invalid() && shownNow.text !== '') this.text.set(shownNow.text);
	}

	protected toggle(): void {
		if (this.disabled()) return;
		this.open.set(!this.open());
		if (this.open()) {
			this.query.set('');
			this.active.set(Math.max(0, this.shown().findIndex((row) => row.code === this.country())));
			void this.loadFlags();
			afterNextRender(() => this.searchBox()?.nativeElement.focus(), { injector: this.injector });
		}
	}

	protected choose(row: CountryRow): void {
		this.country.set(row.code);
		this.open.set(false);
		// The same digits, read for the new country.
		this.emit();
		this.root()?.nativeElement.querySelector<HTMLInputElement>('input[type="tel"]')?.focus();
	}

	protected onSearchKey(event: KeyboardEvent): void {
		const shown = this.shown();
		// Nothing in the list submits the form around the field.
		if (event.key === 'Enter') {
			event.preventDefault();
			const row = shown[this.active()] ?? shown[0];
			if (row !== undefined) this.choose(row);
		} else if (event.key === 'ArrowDown') {
			event.preventDefault();
			this.active.set(Math.min(shown.length - 1, this.active() + 1));
		} else if (event.key === 'ArrowUp') {
			event.preventDefault();
			this.active.set(Math.max(0, this.active() - 1));
		} else if (event.key === 'Escape') {
			event.preventDefault();
			this.open.set(false);
		}
	}

	protected outside(event: MouseEvent): void {
		const root = this.root()?.nativeElement;
		if (this.open() && root !== undefined && !root.contains(event.target as Node)) this.open.set(false);
	}
}
