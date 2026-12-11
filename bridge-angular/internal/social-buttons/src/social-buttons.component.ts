import { ChangeDetectionStrategy, Component, effect, input } from '@angular/core';
import type { SocialProvider, SocialStartInput } from '@nebulr-group/bridge-auth-core';
import type { BridgeMessages } from '@nebulr-group/bridge-angular/internal/core';
import { ProviderButtons } from '@nebulr-group/bridge-angular/internal/provider-buttons';

/** One warning per page for the deprecated `label`. */
let warned = false;

/**
 * "Continue with Google" and the other social providers the app offers (its sign-in options' `social`), each with its
 * provider's logo, colours and words (TBP-1284). A click sends the browser to the provider; its answer comes back to the
 * sign-in page (`returnPage`), where SignInForm finishes it in this browser. On the sign-up form, `intent="sign-up"`
 * makes an account for an address that has none, with the form's plan and attribution.
 */
@Component({
	selector: 'bridge-social-buttons',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [ProviderButtons],
	template: `<bridge-provider-buttons [providers]="providers()" [intent]="intent()" [returnPage]="returnPage()" [signUp]="signUp()" [disabled]="disabled()" [onError]="onError()" [messages]="messages()" />`,
})
export class SocialButtons {
	/** The providers to show: the app's sign-in options' `social`. Shown in the web's order: Google, Apple, Microsoft, GitHub, LinkedIn, Facebook. */
	readonly providers = input.required<readonly SocialProvider[]>();
	readonly intent = input<'sign-in' | 'sign-up'>('sign-in');
	/** The page the provider's answer comes back to. @default this page */
	readonly returnPage = input<string | undefined>(undefined);
	/** For a sign-up: what the sign-up form would send, read at the click. */
	readonly signUp = input<(() => Omit<SocialStartInput, 'intent' | 'returnPage'>) | undefined>(undefined);
	readonly disabled = input(false);
	readonly onError = input<((message: string, error: unknown) => void) | undefined>(undefined);
	/**
	 * @deprecated since 1.0.0-alpha.39 (TBP-1284): each provider's button says the words its provider allows ("Continue
	 * with Google", "Sign in with Microsoft"), so this is no longer read. Change the words through `messages`
	 * (`social.continueWith`, `social.signInWith`) for another language.
	 */
	readonly label = input<((name: string) => string) | undefined>(undefined);
	readonly messages = input<BridgeMessages | undefined>(undefined);

	constructor() {
		effect(() => {
			if (this.label() !== undefined && !warned) {
				warned = true;
				console.warn("[bridge] SocialButtons: `label` is deprecated and no longer read: each provider's button says the words its provider allows (TBP-1284).");
			}
		});
	}
}
