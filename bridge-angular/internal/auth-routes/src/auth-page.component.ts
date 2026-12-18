import { afterNextRender, ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { readReturnTo, signInPlaceOf, signsInOnHostedPage, withReturnTo, type SignInMismatch } from '@nebulr-group/bridge-auth-core';
import {
	chooseEmail,
	emailChosen,
	errorMessage,
	firstView,
	getBridge,
	isCodePage,
	isTvLike,
	me,
	mismatchBlocks,
	mismatchOf,
	mismatchText,
	parseAuthPage,
	peekConfig,
	phoneSignInOf,
	ROUTE_PARAM,
	session,
	signedIn,
	useServerSignIn,
	useTranslator,
	warnMismatch,
	type BridgeMessages,
	type PhoneSignIn,
} from '@nebulr-group/bridge-angular/internal/core';
import { Alert } from '@nebulr-group/bridge-angular/internal/alert';
import { AuthFormWrapper } from '@nebulr-group/bridge-angular/internal/auth-form-wrapper';
import { DeviceApproval } from '@nebulr-group/bridge-angular/internal/device-approval';
import { DeviceSignIn } from '@nebulr-group/bridge-angular/internal/device-sign-in';
import { EmailChangeLanding } from '@nebulr-group/bridge-angular/internal/email-change-landing';
import { ForgotPassword } from '@nebulr-group/bridge-angular/internal/forgot-password';
import { HandoffSignIn } from '@nebulr-group/bridge-angular/internal/handoff-sign-in';
import { HostedCallback } from '@nebulr-group/bridge-angular/internal/hosted-callback';
import { HostedSignIn } from '@nebulr-group/bridge-angular/internal/hosted-sign-in';
import { InviteLanding } from '@nebulr-group/bridge-angular/internal/invite-landing';
import { MagicLinkLanding } from '@nebulr-group/bridge-angular/internal/magic-link-landing';
import { MyProfile } from '@nebulr-group/bridge-angular/internal/my-profile';
import { PasskeySetupLanding } from '@nebulr-group/bridge-angular/internal/passkey-setup-landing';
import { ProfileSecuritySettings } from '@nebulr-group/bridge-angular/internal/profile-security-settings';
import { SetPassword } from '@nebulr-group/bridge-angular/internal/set-password';
import { SignInForm } from '@nebulr-group/bridge-angular/internal/sign-in-form';
import { SignUpForm } from '@nebulr-group/bridge-angular/internal/sign-up-form';
import { Spinner } from '@nebulr-group/bridge-angular/internal/spinner';
import { TeamPanel } from '@nebulr-group/bridge-angular/internal/team-panel';
import { VerifyEmail } from '@nebulr-group/bridge-angular/internal/verify-email';
import { WorkspaceChooser } from '@nebulr-group/bridge-angular/internal/workspace-chooser';

/**
 * The page `BridgeAuthRoutes` serves: bridge-svelte's `<BridgeAuthRoutes>`, one page per address under the auth base.
 * Signed out, profile, security, team and device go to sign-in first and come back (TBP-1074). The route's
 * `data.messages` changes the copy.
 */
@Component({
	selector: 'bridge-auth-page',
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: { style: 'display: contents' },
	imports: [
		Alert,
		AuthFormWrapper,
		DeviceApproval,
		DeviceSignIn,
		EmailChangeLanding,
		ForgotPassword,
		HandoffSignIn,
		HostedCallback,
		HostedSignIn,
		InviteLanding,
		MagicLinkLanding,
		MyProfile,
		PasskeySetupLanding,
		ProfileSecuritySettings,
		SetPassword,
		SignInForm,
		SignUpForm,
		Spinner,
		TeamPanel,
		VerifyEmail,
		WorkspaceChooser,
	],
	template: `
		@if (current(); as p) {
			<div [attr.data-bridge-auth-route]="p" style="display: contents">
				<div class="bridge-auth-page">
					@if (((p === 'sign-in' || p === 'sign-up') && (onHosted() === null || mismatch() === undefined)) || ((p === 'phone' || (p === 'sign-in' && (config?.hosted || onHosted()))) && phone() === undefined)) {
						<div class="bridge-auth-settling" data-bridge-auth-settling><bridge-spinner [size]="24" /></div>
					} @else if (mismatchOn(p); as disagree) {
						<bridge-auth-form-wrapper [heading]="t()('login.heading')" [attr.data-bridge-sign-in-mismatch]="disagree">
							<bridge-alert variant="error">{{ mismatchMessage(disagree) }}</bridge-alert>
						</bridge-auth-form-wrapper>
					} @else if (p === 'phone') {
						@if (phone() === null) {
							<bridge-auth-form-wrapper [heading]="t()('phone.heading')" data-bridge-phone-off>
								<bridge-alert variant="info">{{ t()('phone.off') }}</bridge-alert>
								<a class="bridge-btn bridge-btn-primary" [attr.href]="authBase + '/sign-in'">{{ t()('login.submit') }}</a>
							</bridge-auth-form-wrapper>
						} @else {
							<bridge-device-sign-in [messages]="messages()" [onUseEmail]="phone() === 'only' ? undefined : useEmailThenSignIn" [onSignedIn]="afterSwitch" />
						}
					} @else if (p === 'sign-in' && (config?.hosted || onHosted()) && hostedPhoneFirst()) {
						<bridge-device-sign-in [messages]="messages()" [onUseEmail]="phone() === 'only' ? undefined : useEmail" [onSignedIn]="afterSwitch" />
					} @else if ((p === 'sign-in' || p === 'sign-up') && config?.serverSession && config?.hosted) {
						<bridge-hosted-sign-in [messages]="messages()" [page]="p" />
					} @else if (p === 'sign-in' && config?.hosted) {
						<bridge-hosted-sign-in [messages]="messages()" />
					} @else if ((p === 'sign-in' || p === 'sign-up') && onHosted()) {
						<bridge-hosted-sign-in [messages]="messages()" [page]="p" [redirectUri]="hostedReturn()" />
					} @else if ((p === 'sign-in' || p === 'sign-up') && serverRequest() !== 'ready') {
						@if (serverRequest() === 'starting') {
							<div class="bridge-auth-settling" data-bridge-auth-settling><bridge-spinner [size]="24" /></div>
						} @else {
							<bridge-auth-form-wrapper [heading]="t()('login.heading')" data-bridge-server-sign-in="failed">
								<bridge-alert variant="error">{{ serverFailure() }}</bridge-alert>
							</bridge-auth-form-wrapper>
						}
					} @else if (p === 'sign-in') {
						<bridge-sign-in-form [messages]="messages()" />
					} @else if (p === 'callback') {
						<bridge-hosted-callback [messages]="messages()" />
					} @else if (p === 'sign-up') {
						<bridge-sign-up-form [messages]="messages()" />
					} @else if (p === 'verify-email') {
						<bridge-verify-email [messages]="messages()" />
					} @else if (p === 'forgot-password') {
						<bridge-forgot-password [messages]="messages()" />
					} @else if (p === 'set-password') {
						<bridge-set-password [messages]="messages()" />
					} @else if (p === 'invite') {
						<bridge-invite-landing [messages]="messages()" />
					} @else if (p === 'magic-link') {
						<bridge-magic-link-landing [messages]="messages()" />
					} @else if (p === 'passkey-setup') {
						<bridge-passkey-setup-landing [messages]="messages()" />
					} @else if (p === 'email-change' || p === 'email-revert') {
						<bridge-email-change-landing [kind]="p" [messages]="messages()" />
					} @else if (p === 'handoff') {
						<bridge-handoff-sign-in [messages]="messages()" />
					} @else if (p === 'profile') {
						@if (signedIn()) {
							<div class="bridge-auth-profile" data-bridge-auth-profile><bridge-my-profile [messages]="messages()" /></div>
						} @else {
							<div class="bridge-auth-settling" data-bridge-auth-settling><bridge-spinner [size]="24" /></div>
						}
					} @else if (p === 'security') {
						@if (signedIn() && me().value; as person) {
							<div class="bridge-auth-profile" data-bridge-auth-security><bridge-profile-security-settings [email]="person.email" [messages]="messages()" /></div>
						} @else {
							<div class="bridge-auth-settling" data-bridge-auth-settling><bridge-spinner [size]="24" /></div>
						}
					} @else if (p === 'team') {
						@if (signedIn()) {
							<div class="bridge-auth-team" data-bridge-auth-team><bridge-team-panel /></div>
						} @else {
							<div class="bridge-auth-settling" data-bridge-auth-settling><bridge-spinner [size]="24" /></div>
						}
					} @else if (p === 'device') {
						@if (signedIn()) {
							<bridge-device-approval [messages]="messages()" />
						} @else {
							<div class="bridge-auth-settling" data-bridge-auth-settling><bridge-spinner [size]="24" /></div>
						}
					} @else if (p === 'workspaces') {
						@if (signedIn()) {
							<bridge-auth-form-wrapper [heading]="t()('workspace.chooseHeading')">
								<bridge-workspace-chooser [onSwitch]="afterSwitch" [messages]="messages()" />
							</bridge-auth-form-wrapper>
						} @else {
							<bridge-sign-in-form [messages]="messages()" />
						}
					}
				</div>
			</div>
		}
	`,
})
export class BridgeAuthPage {
	private readonly route = inject(ActivatedRoute);
	private readonly router = inject(Router);
	private readonly params = toSignal(this.route.paramMap);
	private readonly data = toSignal(this.route.data);

	protected readonly messages = computed(() => this.data()?.['messages'] as BridgeMessages | undefined);
	protected readonly t = useTranslator(() => this.messages());
	protected readonly current = computed(() => parseAuthPage(this.params()?.get(ROUTE_PARAM)));
	protected readonly config = peekConfig();
	protected readonly authBase = this.config?.authBase ?? '/auth';
	protected readonly signedIn = signedIn;
	protected readonly me = me;

	/**
	 * Where users sign in, as the app's "Your app" setting says (TBP-871): on Bridge's pages, the sign-in and sign-up
	 * pages hand over to Bridge's hosted page, with no code change. Asked once; an app whose code sets `hosted`, or a page
	 * that signs in for other apps, decides by its config as before. Null while asked.
	 */
	private readonly asks = !this.config?.hosted && !this.config?.signInRequests;
	protected readonly onHosted = signal<boolean | null>(this.asks ? null : false);
	/** Where Bridge's page sends the person back then: the app's return path, which is valid on every address it lists. */
	protected readonly hostedReturn = signal<string | undefined>(undefined);
	/**
	 * How the app shows "Sign in with your phone" (TBP-1216), null when it has it off; undefined while asked. A page that
	 * signs in for other apps' requests (Bridge's hosted page) never offers it: the code would sign in this page, not the app.
	 */
	protected readonly phone = signal<PhoneSignIn | null | undefined>(this.config?.signInRequests || this.config?.serverSession ? null : undefined);
	/**
	 * Whether the app's "Users sign in" setting and this code disagree (one console warning either way). A hosted page
	 * that is off: the sign-in pages say so instead of handing over to it (the developer's message in development,
	 * "Sign-in isn't set up yet." otherwise). The code's `hosted` while the app signs in on its own pages: the developer's
	 * message in development; in production the page hands over as before. Undefined while asked; never on a page that
	 * signs in for other apps.
	 */
	private readonly checksSetting = !this.config?.signInRequests;
	protected readonly mismatch = signal<SignInMismatch | null | undefined>(this.checksSetting ? undefined : null);

	/**
	 * Server session mode with the app's own forms (TBP-1319, the default): the app's server starts the sign-in, and the
	 * forms sign in on its request, so a finished sign-in goes to the server's callback with the code. 'ready' once the
	 * request is in use, or when the server does not start it here. One view of the page starts one sign-in: the server
	 * allows a few starts a minute per address.
	 */
	protected readonly serverRequest = signal<'starting' | 'ready' | 'failed'>(this.config?.serverSession && !this.config?.hosted ? 'starting' : 'ready');
	protected readonly serverFailure = signal<string>('');
	private serverStarted = false;
	private readonly tvLike = signal(false);
	private readonly usesEmail = signal(emailChosen());

	/**
	 * An app that signs in on Bridge's hosted page (TBP-871) signs in with the phone here, in the app: the code view first
	 * on a TV-like screen or when it is the only way, the hosted page one tap away. Its own forms decide in SignInForm.
	 */
	protected readonly hostedPhoneFirst = computed(() => {
		const phone = this.phone();
		if (this.usesEmail() || phone === undefined) return false;
		this.params();
		const toCodePage = isCodePage(readReturnTo(location.href, this.config?.returnToParam), this.authBase);
		return firstView(phone, { tvLike: this.tvLike(), toCodePage }) === 'code';
	});

	constructor() {
		afterNextRender(() => {
			this.tvLike.set(isTvLike());
			if (!this.asks && this.phone() === null && !this.checksSetting) return;
			getBridge()
				.signIn.options()
				.then((found) => {
					this.phone.set(phoneSignInOf(found));
					if (this.checksSetting) {
						const disagree = mismatchOf(found, this.config?.hosted);
						this.mismatch.set(disagree);
						if (disagree !== null) warnMismatch(disagree);
					}
					if (!this.asks) return;
					const place = signInPlaceOf(found);
					if (place !== null) this.hostedReturn.set(new URL(place.returnPath, location.origin).toString());
					this.onHosted.set(signsInOnHostedPage(found));
				})
				.catch(() => {
					this.phone.set(null);
					this.onHosted.set(false);
					this.mismatch.set(null);
				});
		});

		effect(() => {
			const current = this.current();
			const base = this.config?.serverSession ?? null;
			if (base === null || typeof window === 'undefined' || this.serverStarted || this.serverRequest() !== 'starting') return;
			if ((current !== 'sign-in' && current !== 'sign-up') || this.onHosted() !== false) return;
			this.serverStarted = true;
			useServerSignIn(getBridge(), base, readReturnTo(location.href, this.config?.returnToParam) ?? this.config?.afterSignIn ?? '/')
				.then(() => this.serverRequest.set('ready'))
				.catch((error: unknown) => {
					this.serverFailure.set(errorMessage(error, this.t(), 'error.unavailable'));
					this.serverRequest.set('failed');
				});
		});

		// The profile page or a device's code page signed out (TBP-1074): to sign-in, coming back here after, the code kept
		// in the address. Once the session is known, never while it loads.
		effect(() => {
			const current = this.current();
			if ((current !== 'profile' && current !== 'device' && current !== 'security' && current !== 'team') || session().status === 'loading' || signedIn()) return;
			void this.router.navigateByUrl(withReturnTo(`${this.authBase}/sign-in`, `${location.pathname}${location.search}`, this.config?.returnToParam), { replaceUrl: true });
		});
	}

	/** The mismatch this page shows instead of going on, or null: only on a page that hands over to Bridge's hosted page. */
	protected mismatchOn(page: string): SignInMismatch | null {
		const disagree = this.mismatch();
		if (!disagree) return null;
		return mismatchBlocks(disagree, this.handsOver(page)) ? disagree : null;
	}

	/** Whether this page hands over to Bridge's hosted page, as the template's branches decide. */
	private handsOver(page: string): boolean {
		const hosted = Boolean(this.config?.hosted);
		if (page === 'sign-in') return hosted || Boolean(this.onHosted());
		if (page === 'sign-up') return Boolean(this.onHosted()) || (Boolean(this.config?.serverSession) && hosted);
		return false;
	}

	protected mismatchMessage(disagree: SignInMismatch): string {
		return mismatchText(disagree, this.t());
	}

	protected readonly useEmail = (): void => {
		chooseEmail();
		this.usesEmail.set(true);
	};

	protected readonly useEmailThenSignIn = (): void => {
		chooseEmail();
		void this.router.navigateByUrl(withReturnTo(`${this.authBase}/sign-in`, readReturnTo(location.href, this.config?.returnToParam) ?? '', this.config?.returnToParam));
	};

	protected readonly afterSwitch = (): void => {
		void this.router.navigateByUrl(readReturnTo(location.href, this.config?.returnToParam) ?? this.config?.afterSignIn ?? '/');
	};
}
