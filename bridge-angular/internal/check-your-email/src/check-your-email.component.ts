import { NgTemplateOutlet } from '@angular/common';
import { afterNextRender, ChangeDetectionStrategy, Component, DestroyRef, inject, input, signal, type TemplateRef } from '@angular/core';
import { Router } from '@angular/router';
import { getBridge, onSignUpFinished, peekConfig, session, useTranslator, type BridgeMessages } from '@nebulr-group/bridge-angular/internal/core';
import { Alert } from '@nebulr-group/bridge-angular/internal/alert';
import { AuthFormWrapper } from '@nebulr-group/bridge-angular/internal/auth-form-wrapper';

/**
 * "Check your email" after a social sign-up with an address the provider did not confirm (Facebook): Bridge emailed its
 * own link, as it does after a password sign-up, and the sign-up finishes when it is opened in this browser. This tab is
 * told when another tab of the browser finished it, and goes on signed in too (or says so, when the session did not
 * reach it). It is the same step SignUpForm shows once its link is sent.
 */
@Component({
	selector: 'bridge-check-your-email',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [Alert, AuthFormWrapper, NgTemplateOutlet],
	template: `
		<ng-template #descriptionSnippet>
			@if (reason()) {<p class="bridge-step-desc" data-bridge-check-reason>{{ reason() }}</p>}
			<p class="bridge-step-desc" data-bridge-sign-up-sent>{{ t()('signup.successDescription', { email: email() }) }}</p>
		</ng-template>
		<bridge-auth-form-wrapper [heading]="t()('signup.successHeading')" [descriptionSnippet]="descriptionSnippet" [class]="klass()" [attr.style]="styleText()" data-bridge-sign-up-step="sent">
			@if (confirmed()) {
				<bridge-alert variant="success" data-bridge-sign-up-confirmed>{{ t()('signup.confirmedElsewhere') }}</bridge-alert>
			}
			@if (footer()) {<ng-container [ngTemplateOutlet]="footer()!" />}
		</bridge-auth-form-wrapper>
	`,
})
export class CheckYourEmail {
	/** The address Bridge emailed the link to. */
	readonly email = input.required<string>();
	/** Called once signed in. Without it, goes to the return address. */
	readonly onSignIn = input<(() => void) | undefined>(undefined);
	/** Why the address is checked, said above the rest: e.g. a provider that did not confirm it (TBP-1064). @default none */
	readonly reason = input<string | null>(null);
	/** Below the text, inside the card: e.g. "Already have an account? Log in" (TBP-1064). */
	readonly footer = input<TemplateRef<unknown> | null | undefined>();
	readonly messages = input<BridgeMessages | undefined>(undefined);
	/** Classes for the form (bridge-svelte's `class`). */
	readonly klass = input<string | undefined>(undefined, { alias: 'class' });
	/** Inline style for the form (bridge-svelte's `style`). */
	readonly styleText = input<string | undefined>(undefined, { alias: 'style' });

	protected readonly t = useTranslator(() => this.messages());
	protected readonly confirmed = signal(false);
	private readonly config = peekConfig();
	private readonly router = inject(Router);
	private stopRelay: (() => void) | null = null;
	private stopSession: (() => void) | null = null;

	constructor() {
		afterNextRender(() => {
			getBridge();
			const config = this.config;
			if (config !== null && config !== undefined) {
				this.stopRelay = onSignUpFinished(config.issuer, () => {
					this.confirmed.set(true);
					this.stopSession?.();
					let left = false;
					this.stopSession = session.subscribe((state) => {
						if (left || state.status !== 'signed-in') return;
						left = true;
						const onSignIn = this.onSignIn();
						if (onSignIn) onSignIn();
						else void this.router.navigateByUrl(config.afterSignIn ?? '/');
					});
				});
			}
		});
		inject(DestroyRef).onDestroy(() => {
			this.stopRelay?.();
			this.stopSession?.();
		});
	}
}
