import { afterNextRender, ChangeDetectionStrategy, Component, DestroyRef, inject, input, signal, type TemplateRef } from '@angular/core';
import { readReturnTo, stashReturnTo } from '@nebulr-group/bridge-auth-core';
import { errorMessage, getBridge, leaveFor, peekConfig, useTranslator, type BridgeMessages } from '@nebulr-group/bridge-angular/internal/core';
import { Alert } from '@nebulr-group/bridge-angular/internal/alert';
import { AuthFormWrapper } from '@nebulr-group/bridge-angular/internal/auth-form-wrapper';
import { Spinner } from '@nebulr-group/bridge-angular/internal/spinner';

/**
 * Hosted mode (`hosted` in the config), the sign-in page: starts a sign-in request at Bridge and sends the browser to the
 * page Bridge hosts for the app. `HostedCallback` finishes it when the person comes back.
 */
@Component({
	selector: 'bridge-hosted-sign-in',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [Alert, AuthFormWrapper, Spinner],
	template: `
		@if (failure() === null) {
			<bridge-auth-form-wrapper [heading]="null" data-bridge-hosted="starting">
				<div class="bridge-auth-settling" data-bridge-auth-settling>
					<bridge-spinner [size]="24" />
				</div>
			</bridge-auth-form-wrapper>
		} @else {
			<bridge-auth-form-wrapper [heading]="t()('login.heading')" [headingSnippet]="headingSnippet()" data-bridge-hosted="failed">
				<bridge-alert variant="error">{{ failure() }}</bridge-alert>
			</bridge-auth-form-wrapper>
		}
	`,
})
export class HostedSignIn {
	readonly headingSnippet = input<TemplateRef<unknown> | null | undefined>();
	readonly messages = input<BridgeMessages | undefined>(undefined);
	/** Open Bridge's page on its sign-up form. */
	readonly page = input<'sign-in' | 'sign-up'>('sign-in');
	/** Where Bridge's page sends the person back. Default: the config's `hosted.redirectUri`, else `<origin><auth base>/callback`. */
	readonly redirectUri = input<string | undefined>(undefined);

	protected readonly t = useTranslator(() => this.messages());
	protected readonly failure = signal<string | null>(null);
	// A page left in this tab without a reload (back, a link) stops asking for the hosted page again.
	private stopLeaving: (() => void) | null = null;

	constructor() {
		inject(DestroyRef).onDestroy(() => this.stopLeaving?.());
		afterNextRender(() => void this.start());
	}

	private async start(): Promise<void> {
		const config = peekConfig();
		const form = this.page();
		try {
			const hosted = config?.hosted ?? {};
			const redirectUri = this.redirectUri() ?? hosted.redirectUri ?? new URL(`${config?.authBase ?? '/auth'}/callback`, location.origin).toString();
			// Where to go once signed in survives the trip to Bridge's page, in this tab.
			stashReturnTo(readReturnTo(location.href, config?.returnToParam));
			// Asked again while this page is still here: WebKit sometimes never finishes the hop to the hosted page (TBP-987, core/leave.ts).
			this.stopLeaving = leaveFor(await getBridge().hosted.start({ redirectUri, ...(form === 'sign-up' ? { page: 'sign-up' as const } : {}), ...(hosted.linkAddress === undefined ? {} : { linkAddress: hosted.linkAddress }) }));
		} catch (error) {
			this.failure.set(errorMessage(error, this.t(), 'error.unavailable'));
		}
	}
}
