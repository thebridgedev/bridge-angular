import { afterNextRender, ChangeDetectionStrategy, Component, effect, ElementRef, inject, Injector, input, model, viewChild } from '@angular/core';
import { codeDigits } from '@nebulr-group/bridge-angular/internal/core';

/**
 * A six-digit code field: one input, drawn as six boxes. It takes digits only (`inputmode="numeric"`), offers the
 * code from a text message or email in the keyboard's suggestions (`autocomplete="one-time-code"`), and keeps the digits
 * of a pasted code ("123 456", "Your code: 123456"). Screen readers hear one field with its label. `onComplete` runs
 * once all six digits are in. The first box has the cursor as soon as the field shows (TBP-1142); a new `error` (a wrong
 * or expired code, which the form says right under the boxes) empties them and puts the cursor back in the first, so
 * the next code is typed or pasted straight away. `[(value)]` is the code. The element is bridge-svelte's
 * `<div class="bridge-form-group bridge-code-field">`.
 */
@Component({
	selector: 'bridge-code-input',
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: { class: 'bridge-form-group bridge-code-field', 'data-bridge-code-input': '' },
	template: `
		<label [attr.for]="id()">{{ label() }}</label>
		<div class="bridge-code-boxes" [style.--bridge-code-length]="length()">
			<input
				#field
				[attr.id]="id()"
				[attr.name]="name() ?? null"
				type="text"
				inputmode="numeric"
				pattern="[0-9]*"
				autocomplete="one-time-code"
				[attr.maxlength]="length()"
				spellcheck="false"
				[attr.aria-invalid]="invalid() ? 'true' : null"
				[attr.aria-describedby]="describedBy() ?? null"
				[disabled]="disabled()"
				[value]="value()"
				(input)="take($any($event.currentTarget).value)"
				(paste)="paste($event)"
			/>
			<div class="bridge-code-slots" aria-hidden="true">
				@for (index of slots(); track index) {
					<span class="bridge-code-slot" [attr.data-filled]="index < value().length ? 'true' : null" [attr.data-active]="index === min(value().length, length() - 1) ? 'true' : null">{{ value()[index] ?? '' }}</span>
				}
			</div>
		</div>
	`,
})
export class CodeInput {
	readonly value = model('');
	/** The field's label, read by screen readers and shown above the boxes. */
	readonly label = input.required<string>();
	readonly id = input('bridge-code');
	readonly name = input<string | undefined>(undefined);
	readonly length = input(6);
	readonly disabled = input(false);
	/** Marks the field as refused (a wrong code): `aria-invalid`. */
	readonly invalid = input(false);
	/** The id of the message that explains the field, such as the error. */
	readonly describedBy = input<string | undefined>(undefined);
	/** The refusal of the code typed, which the form says under the boxes: each new one empties them and focuses the first. */
	readonly error = input<string | null | undefined>(null);
	/** Put the cursor in the first box when the field shows. @default true */
	readonly focusOnShow = input(true);
	readonly onComplete = input<((code: string) => void) | undefined>(undefined);

	private readonly field = viewChild<ElementRef<HTMLInputElement>>('field');
	private readonly injector = inject(Injector);
	protected readonly min = Math.min;
	protected slots(): number[] {
		return Array.from({ length: this.length() }, (_, index) => index);
	}

	/** The refusal the boxes were last emptied for: the same one, still shown, empties nothing again. */
	private answered: string | null = null;
	/** Whether the field has had the cursor since it showed: given once, the first time it may take it. */
	private shown = false;

	constructor() {
		// The form is often busy while the boxes appear (its answer is still coming), and a disabled field cannot take the
		// cursor: it is given the first time the field is enabled.
		effect(() => {
			if (!this.focusOnShow() || this.shown || this.disabled() || this.field() === undefined) return;
			this.shown = true;
			this.focusSoon();
		});
		effect(() => {
			const refused = this.error() ?? null;
			if (refused === null) {
				this.answered = null;
				return;
			}
			// While the form is busy the field is disabled and cannot take the cursor: this runs again when it is not.
			if (this.disabled() || refused === this.answered) return;
			this.answered = refused;
			this.value.set('');
			this.focusSoon();
		});
	}

	private focusSoon(): void {
		afterNextRender(() => this.field()?.nativeElement.focus(), { injector: this.injector });
	}

	protected take(next: string): void {
		const digits = codeDigits(next, this.length());
		const was = this.value();
		this.value.set(digits);
		// The field shows exactly what is kept: the digits only.
		const field = this.field()?.nativeElement;
		if (field !== undefined && field.value !== digits) field.value = digits;
		if (digits.length === this.length() && digits !== was) this.onComplete()?.(digits);
	}

	protected paste(event: ClipboardEvent): void {
		const pasted = event.clipboardData?.getData('text') ?? '';
		if (pasted === '') return;
		event.preventDefault();
		this.take(pasted);
	}
}
