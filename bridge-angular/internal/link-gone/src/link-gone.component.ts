import { ChangeDetectionStrategy, Component, input, type TemplateRef } from '@angular/core';
import { useTranslator, type BridgeMessages } from '@nebulr-group/bridge-angular/internal/core';
import { Alert } from '@nebulr-group/bridge-angular/internal/alert';
import { AuthFormWrapper } from '@nebulr-group/bridge-angular/internal/auth-form-wrapper';
import { NoReferrer } from '@nebulr-group/bridge-angular/internal/no-referrer';

/**
 * A link that was used already, or has expired: says so clearly, with a way to get a new one.
 */
@Component({
	selector: 'bridge-link-gone',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [Alert, AuthFormWrapper, NoReferrer],
	template: `
		<bridge-no-referrer />
		<bridge-auth-form-wrapper [heading]="heading()" [headingSnippet]="headingSnippet()" [attr.data-bridge-link]="state()" [class]="klass()" [attr.style]="styleText()">
			<bridge-alert variant="error">{{ state() === 'used' ? t()('link.used') : t()('link.expired') }}</bridge-alert>
			<div class="bridge-form-footer">
				<a [attr.href]="href()" class="bridge-link" data-bridge-link-new>{{ t()('link.getNew') }}</a>
			</div>
		</bridge-auth-form-wrapper>
	`,
})
export class LinkGone {
	readonly heading = input.required<string | null>();
	readonly headingSnippet = input<TemplateRef<unknown> | null | undefined>();
	/** Which it is. */
	readonly state = input.required<'used' | 'expired'>();
	/** Where a new link is asked for. */
	readonly href = input.required<string>();
	readonly messages = input<BridgeMessages | undefined>(undefined);
	/** Classes for the form (bridge-svelte's `class`). */
	readonly klass = input<string | undefined>(undefined, { alias: 'class' });
	/** Inline style for the form (bridge-svelte's `style`). */
	readonly styleText = input<string | undefined>(undefined, { alias: 'style' });

	protected readonly t = useTranslator(() => this.messages());
}
