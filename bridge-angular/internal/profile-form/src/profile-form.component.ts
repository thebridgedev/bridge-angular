import { ChangeDetectionStrategy, Component, computed, effect, input, signal, untracked } from '@angular/core';
import type { Me } from '@nebulr-group/bridge-auth-core';
import { errorMessage, FieldChecks, getBridge, me, signalNewName, useTranslator } from '@nebulr-group/bridge-angular/internal/core';
import { Alert } from '@nebulr-group/bridge-angular/internal/alert';
import { PhoneInput } from '@nebulr-group/bridge-angular/internal/phone-input';
import { Spinner } from '@nebulr-group/bridge-angular/internal/spinner';

type Profile = Pick<Me, 'email' | 'firstName' | 'lastName' | 'phoneNumber'>;

/**
 * The signed-in person's own profile: name and phone number. The element is bridge-svelte's
 * `<div data-bridge-team-profile>`.
 */
@Component({
	selector: 'bridge-profile-form',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [Alert, PhoneInput, Spinner],
	host: { 'data-bridge-team-profile': '' },
	template: `
		<h3 class="bridge-team-section-title">{{ t()('team.profile.heading') }}</h3>

		@if (base() === null) {
			@if (profile().error) {
				<div class="bridge-team-alert"><bridge-alert variant="error">{{ errorMessage(profile().error, t()) }}</bridge-alert></div>
			} @else {
				<div class="bridge-team-loading">
					<bridge-spinner [size]="32" />
					<span>{{ t()('team.profile.loading') }}</span>
				</div>
			}
		} @else {
			@if (error()) {
				<div class="bridge-team-alert"><bridge-alert variant="error">{{ error() }}</bridge-alert></div>
			}
			@if (success()) {
				<div class="bridge-team-alert"><bridge-alert variant="success">{{ success() }}</bridge-alert></div>
			}

			<form class="bridge-team-form" novalidate (submit)="$event.preventDefault(); save($any($event.currentTarget))">
				<div class="bridge-team-form-group">
					<label for="bridge-profile-email">{{ t()('team.email') }}</label>
					<input id="bridge-profile-email" type="email" [value]="base()!.email" disabled />
				</div>

				<div class="bridge-team-form-row">
					<div class="bridge-team-form-group">
						<label for="bridge-profile-first-name">{{ t()('team.profile.firstName') }}</label>
						<input id="bridge-profile-first-name" type="text" autocomplete="given-name" [value]="firstName()" (input)="firstName.set($any($event.currentTarget).value)" [disabled]="saving()" />
					</div>

					<div class="bridge-team-form-group">
						<label for="bridge-profile-last-name">{{ t()('team.profile.lastName') }}</label>
						<input id="bridge-profile-last-name" type="text" autocomplete="family-name" [value]="lastName()" (input)="lastName.set($any($event.currentTarget).value)" [disabled]="saving()" />
					</div>
				</div>

				<div class="bridge-team-form-group">
					<label for="bridge-profile-phone">{{ t()('team.profile.phone') }}</label>
					<bridge-phone-input [id]="'bridge-profile-phone'" [name]="'phone'" [(value)]="phoneNumber" [(invalid)]="phoneInvalid" [disabled]="saving()" [problem]="phoneProblem()" />
				</div>

				<div class="bridge-team-form-actions">
					<button type="submit" class="bridge-btn bridge-btn-primary" [disabled]="saving() || !dirty()">
						@if (saving()) {<bridge-spinner [size]="16" /> {{ t()('team.profile.saving') }}} @else {{{ t()('team.saveChanges') }}}
					</button>
				</div>
			</form>
		}
	`,
})
export class ProfileForm {
	readonly onError = input<((error: unknown) => void) | undefined>(undefined);

	protected readonly t = useTranslator(() => undefined);
	protected readonly errorMessage = errorMessage;
	protected readonly profile = me;

	protected readonly base = signal<Profile | null>(null);
	protected readonly firstName = signal('');
	protected readonly lastName = signal('');
	protected readonly phoneNumber = signal('');
	protected readonly phoneInvalid = signal(false);
	protected readonly saving = signal(false);
	protected readonly error = signal<string | null>(null);
	protected readonly success = signal<string | null>(null);

	private readonly changed = computed(() => {
		const fields: { firstName?: string; lastName?: string; phoneNumber?: string } = {};
		const base = this.base();
		if (base === null) return fields;
		if (this.firstName().trim() !== (base.firstName ?? '')) fields.firstName = this.firstName().trim();
		if (this.lastName().trim() !== (base.lastName ?? '')) fields.lastName = this.lastName().trim();
		if (this.phoneNumber().trim() !== (base.phoneNumber ?? '')) fields.phoneNumber = this.phoneNumber().trim();
		return fields;
	});
	protected readonly dirty = computed(() => Object.keys(this.changed()).length > 0);

	// TBP-1085: a phone number that cannot exist is said under its field; Enter shows the same pressed and busy state as a click.
	private readonly checks = new FieldChecks();
	protected readonly phoneProblem = computed(() => this.checks.of('phone', this.phoneNumber()));

	constructor() {
		// Fresh values from Bridge fill the form, unless the person is mid-edit.
		effect(() => {
			const value = me().value;
			if (value !== null) untracked(() => !this.dirty() && this.adopt(value));
		});
	}

	private adopt(value: Profile): void {
		this.base.set(value);
		this.firstName.set(value.firstName ?? '');
		this.lastName.set(value.lastName ?? '');
		this.phoneNumber.set(value.phoneNumber ?? '');
	}

	protected async save(form: HTMLFormElement | null = null): Promise<void> {
		if (!this.dirty() || this.saving()) return;
		const t = this.t();
		// A number that cannot exist for the chosen country is caught here, before anything is saved.
		if (!this.checks.check(form, { phone: this.phoneInvalid() ? t('phone.invalid') : undefined }, { phone: this.phoneNumber() })) return;
		this.saving.set(true);
		this.error.set(null);
		this.success.set(null);
		try {
			const changed = this.changed();
			const nameChanged = changed.firstName !== undefined || changed.lastName !== undefined;
			const saved = await getBridge().me.update(changed);
			this.adopt(saved);
			this.success.set(this.t()('team.profile.saved'));
			// Their passkeys show the new name in the password manager too.
			void signalNewName(getBridge(), saved, nameChanged);
			await me.refresh();
		} catch (err) {
			this.error.set(errorMessage(err, this.t()));
			this.onError()?.(err);
		} finally {
			this.saving.set(false);
		}
	}
}
