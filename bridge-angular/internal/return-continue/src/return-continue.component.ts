import { ChangeDetectionStrategy, Component, computed, input, type TemplateRef } from '@angular/core';
import { safeReturn, useTranslator, type BridgeMessages } from '@nebulr-group/bridge-angular/internal/core';
import { AuthFormWrapper } from '@nebulr-group/bridge-angular/internal/auth-form-wrapper';

/**
 * A sign-in that goes back to the person's own machine (localhost) on an app in production: Bridge asks for a click, so
 * nothing sends the browser back by itself. The button goes back with the code.
 */
@Component({
	selector: 'bridge-return-continue',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [AuthFormWrapper],
	template: `
		<bridge-auth-form-wrapper [heading]="t()('login.heading')" [headingSnippet]="headingSnippet()" data-bridge-return="continue" [class]="klass()" [attr.style]="styleText()">
			<p>{{ t()('return.hint') }}</p>
			<button type="button" class="bridge-btn bridge-btn-primary" data-bridge-return-continue [disabled]="target() === null" (click)="go()">
				{{ t()('return.continue') }}
			</button>
		</bridge-auth-form-wrapper>
	`,
})
export class ReturnContinue {
	/** Where the button goes: the app's registered return with the code. */
	readonly url = input.required<string>();
	readonly headingSnippet = input<TemplateRef<unknown> | null | undefined>();
	readonly messages = input<BridgeMessages | undefined>(undefined);
	/** Classes for the form (bridge-svelte's `class`). */
	readonly klass = input<string | undefined>(undefined, { alias: 'class' });
	/** Inline style for the form (bridge-svelte's `style`). */
	readonly styleText = input<string | undefined>(undefined, { alias: 'style' });

	protected readonly t = useTranslator(() => this.messages());
	protected readonly target = computed(() => safeReturn(this.url()));

	protected go(): void {
		const target = this.target();
		if (target !== null) location.assign(target);
	}
}
