import { ChangeDetectionStrategy, Component, input, type TemplateRef } from '@angular/core';
import { useTranslator, type BridgeMessages } from '@nebulr-group/bridge-angular/internal/core';
import { AuthFormWrapper } from '@nebulr-group/bridge-angular/internal/auth-form-wrapper';
import { NoReferrer } from '@nebulr-group/bridge-angular/internal/no-referrer';
import { Spinner } from '@nebulr-group/bridge-angular/internal/spinner';

/**
 * The page an email link opens: one button. Nothing is used up until it is pressed, so a mail scanner that opens the
 * link first spoils nothing. The label names what the button does ("Confirm my email", "Sign in").
 */
@Component({
	selector: 'bridge-link-confirm',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [AuthFormWrapper, NoReferrer, Spinner],
	template: `
		<bridge-no-referrer />
		<bridge-auth-form-wrapper [heading]="heading()" [headingSnippet]="headingSnippet()" data-bridge-link="confirm" [class]="klass()" [attr.style]="styleText()">
			<!-- A line apart from the button below it (TBP-1087): the step description's own space. -->
			<p class="bridge-step-desc" data-bridge-link-description>{{ description() ?? t()('link.press') }}</p>
			<button type="button" class="bridge-btn bridge-btn-primary" data-bridge-link-confirm [disabled]="busy()" (click)="onconfirm()()">
				@if (busy()) {<bridge-spinner [size]="16" />}
				{{ label() }}
			</button>
		</bridge-auth-form-wrapper>
	`,
})
export class LinkConfirm {
	readonly heading = input.required<string | null>();
	readonly headingSnippet = input<TemplateRef<unknown> | null | undefined>();
	readonly label = input.required<string>();
	/** The line above the button: what pressing it does. "Press the button below to go on." unless given (TBP-1087). */
	readonly description = input<string | undefined>(undefined);
	readonly busy = input(false);
	readonly onconfirm = input.required<() => void>();
	readonly messages = input<BridgeMessages | undefined>(undefined);
	/** Classes for the form (bridge-svelte's `class`). */
	readonly klass = input<string | undefined>(undefined, { alias: 'class' });
	/** Inline style for the form (bridge-svelte's `style`). */
	readonly styleText = input<string | undefined>(undefined, { alias: 'style' });

	protected readonly t = useTranslator(() => this.messages());
}
