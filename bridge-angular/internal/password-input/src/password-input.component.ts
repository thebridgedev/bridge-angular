import { booleanAttribute, ChangeDetectionStrategy, Component, input, model, signal } from '@angular/core';

/** A password field with a show/hide toggle. `[(value)]` is the password. */
@Component({
	selector: 'bridge-password-input',
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		<div class="bridge-password-wrapper">
			<input
				[type]="shown() ? 'text' : 'password'"
				[value]="value()"
				(input)="value.set($any($event.target).value)"
				[attr.id]="id() ?? null"
				[attr.name]="name() ?? null"
				[attr.autocomplete]="autocomplete() ?? null"
				[attr.placeholder]="placeholder() ?? null"
				[required]="required()"
				[disabled]="disabled()"
				[attr.aria-describedby]="ariaDescribedby() ?? null"
				[attr.aria-invalid]="ariaInvalid() ?? null"
				[class]="klass() ?? ''"
			/>
			<button type="button" class="bridge-password-toggle" (click)="shown.set(!shown())" tabindex="-1" [attr.aria-label]="shown() ? hideLabel() : showLabel()">
				@if (shown()) {
					<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/></svg>
				} @else {
					<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
				}
			</button>
		</div>
	`,
})
export class PasswordInput {
	readonly value = model('');
	readonly showLabel = input.required<string>();
	readonly hideLabel = input.required<string>();
	// The input's own attributes bridge-svelte passes on (`...rest`).
	readonly id = input<string>();
	readonly name = input<string>();
	readonly autocomplete = input<string>();
	readonly placeholder = input<string>();
	readonly required = input(false, { transform: booleanAttribute });
	readonly disabled = input(false);
	readonly ariaDescribedby = input<string | undefined>(undefined, { alias: 'aria-describedby' });
	readonly ariaInvalid = input<string | undefined>(undefined, { alias: 'aria-invalid' });
	readonly klass = input<string | undefined>(undefined, { alias: 'class' });

	protected readonly shown = signal(false);
}
