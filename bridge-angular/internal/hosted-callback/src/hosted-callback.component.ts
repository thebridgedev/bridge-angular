import { afterNextRender, ChangeDetectionStrategy, Component, inject, input, signal, type TemplateRef } from '@angular/core';
import { Router } from '@angular/router';
import { takeReturnTo } from '@nebulr-group/bridge-auth-core';
import { errorMessage, getBridge, initiatedStep, peekConfig, useTranslator, type BridgeMessages } from '@nebulr-group/bridge-angular/internal/core';
import { Alert } from '@nebulr-group/bridge-angular/internal/alert';
import { AuthFormWrapper } from '@nebulr-group/bridge-angular/internal/auth-form-wrapper';
import { Spinner } from '@nebulr-group/bridge-angular/internal/spinner';

/**
 * Hosted mode (`hosted` in the config), `<auth base>/callback`: where Bridge's hosted page sends the person back. It
 * checks the return (its `state` and issuer) and trades the code with the verifier this browser kept, then goes on to
 * where the person was going. Opened by the hosted page with only `iss` (no request was started), it starts one of its own.
 */
@Component({
	selector: 'bridge-hosted-callback',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [Alert, AuthFormWrapper, Spinner],
	template: `
		@if (failure() === null) {
			<bridge-auth-form-wrapper [heading]="null" data-bridge-hosted="finishing">
				<div class="bridge-auth-settling" data-bridge-auth-settling>
					<bridge-spinner [size]="24" />
				</div>
			</bridge-auth-form-wrapper>
		} @else {
			<bridge-auth-form-wrapper [heading]="t()('login.heading')" [headingSnippet]="headingSnippet()" data-bridge-hosted="failed">
				<bridge-alert variant="error">{{ failure() }}</bridge-alert>
				<div class="bridge-form-footer">
					<a [href]="authBase + '/sign-in'" class="bridge-link">{{ t()('action.backToSignIn') }}</a>
				</div>
			</bridge-auth-form-wrapper>
		}
	`,
})
export class HostedCallback {
	readonly headingSnippet = input<TemplateRef<unknown> | null | undefined>();
	readonly messages = input<BridgeMessages | undefined>(undefined);

	protected readonly t = useTranslator(() => this.messages());
	private readonly config = peekConfig();
	protected readonly authBase = this.config?.authBase ?? '/auth';
	protected readonly failure = signal<string | null>(null);
	private readonly router = inject(Router);

	constructor() {
		afterNextRender(() => void this.finish());
	}

	private async finish(): Promise<void> {
		const config = this.config;
		const authBase = this.authBase;
		const back = location.href;
		// Bridge's hosted page, opened with no sign-in request, sent the browser here with this app's issuer: start an
		// ordinary sign-in of this app's own, with its own return, so it only ever finishes sign-ins it started. Not in
		// hosted mode, the app's own sign-in or sign-up page.
		const initiated = config ? initiatedStep(back, { issuer: config.issuer, authBase, hosted: config.hosted }) : null;
		if (initiated !== null) {
			history.replaceState(history.state, '', location.pathname);
			try {
				if (initiated.kind === 'own-page') {
					await this.router.navigateByUrl(initiated.to, { replaceUrl: true });
					return;
				}
				const hosted = config?.hosted ?? {};
				const redirectUri = hosted.redirectUri ?? new URL(`${authBase}/callback`, location.origin).toString();
				location.replace(
					await getBridge().hosted.start({
						redirectUri,
						...(hosted.linkAddress === undefined ? {} : { linkAddress: hosted.linkAddress }),
						page: initiated.page,
						...(initiated.plan === null ? {} : { plan: initiated.plan }),
						...(initiated.price === null ? {} : { currency: initiated.price.currency, interval: initiated.price.interval }),
					}),
				);
			} catch (error) {
				this.failure.set(errorMessage(error, this.t(), 'error.unavailable'));
			}
			return;
		}
		// The code and state leave the address bar and the history at once.
		history.replaceState(history.state, '', location.pathname);
		try {
			await getBridge().hosted.finish(back);
			await this.router.navigateByUrl(takeReturnTo() ?? config?.afterSignIn ?? '/', { replaceUrl: true });
		} catch (error) {
			this.failure.set(errorMessage(error, this.t(), 'link.error.invalid'));
		}
	}
}
