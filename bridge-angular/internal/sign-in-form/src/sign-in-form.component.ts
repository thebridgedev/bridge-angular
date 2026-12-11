import { NgTemplateOutlet } from '@angular/common';
import { afterNextRender, ChangeDetectionStrategy, Component, computed, DestroyRef, effect, ElementRef, inject, input, signal, viewChild, type OnInit, type TemplateRef } from '@angular/core';
import { Router } from '@angular/router';
import {
	emailConfirmationOf,
	hostedPageRedirect,
	readCompanyReturn,
	readSocialReturn,
	isBridgeError,
	isPasswordChangeRequired,
	isPasswordExpired,
	passkeyHandOver,
	readReturnTo,
	takeCompanyReturn,
	takeSocialReturn,
	type CompanyLinkRequired,
	type EmailCodeStep,
	type SignInOptions,
	type SignInStep,
	type SignUpCodeStep,
	type SocialProvider,
	type WorkspaceChoice,
} from '@nebulr-group/bridge-auth-core';
import {
	carryEmail,
	chooseEmail,
	continueOnAppPage,
	emailChosen,
	errorMessage,
	FieldChecks,
	fieldValue,
	firstView,
	get,
	getBridge,
	handOff,
	heldReturn,
	holdForLeak,
	holdSignInPage,
	isCodePage,
	isTvLike,
	looksLikeEmail,
	peekConfig,
	phoneSignInOf,
	providerName,
	session,
	showNotice,
	showPressed,
	supportLink,
	takeEndedReason,
	takeSocialProvider,
	useTranslator,
	type BridgeMessages,
} from '@nebulr-group/bridge-angular/internal/core';
import { Alert } from '@nebulr-group/bridge-angular/internal/alert';
import { AuthFormWrapper } from '@nebulr-group/bridge-angular/internal/auth-form-wrapper';
import { CheckYourEmail } from '@nebulr-group/bridge-angular/internal/check-your-email';
import { DeviceSignIn } from '@nebulr-group/bridge-angular/internal/device-sign-in';
import { EmailCodeScreen } from '@nebulr-group/bridge-angular/internal/email-code-screen';
import { FieldError } from '@nebulr-group/bridge-angular/internal/field-error';
import { LeakedPasswordStep } from '@nebulr-group/bridge-angular/internal/leaked-password-step';
import { PasskeyIcon } from '@nebulr-group/bridge-angular/internal/passkey-icon';
import { PasskeyOffer } from '@nebulr-group/bridge-angular/internal/passkey-offer';
import { PasswordInput } from '@nebulr-group/bridge-angular/internal/password-input';
import { ProviderButtons } from '@nebulr-group/bridge-angular/internal/provider-buttons';
import { ReturnContinue } from '@nebulr-group/bridge-angular/internal/return-continue';
import { SecondStepForm } from '@nebulr-group/bridge-angular/internal/second-step-form';
import { SocialButtons } from '@nebulr-group/bridge-angular/internal/social-buttons';
import { Spinner } from '@nebulr-group/bridge-angular/internal/spinner';
import { TermsNotice } from '@nebulr-group/bridge-angular/internal/terms-notice';
import { WorkspaceChooser } from '@nebulr-group/bridge-angular/internal/workspace-chooser';

/** The sign-in form that owns the page's one passkey autofill wait (TBP-1103). */
let autofillOwner: object | null = null;

type SecondStep = Extract<SignInStep, { next: 'second_step' } | { next: 'second_step_setup' }>;

/**
 * Sign in with email and password, or with a sign-in link sent by email (a magic link), then pick a workspace when the
 * person has several. On success it calls `onSignIn`, or goes to the page the person was sent here from (else
 * `auth.afterSignIn`).
 *
 * The form shows the methods the app's sign-in options list: the password fields when it offers passwords, "Email me a
 * sign-in link" when it offers links, and "Sign in with a passkey" when it offers passkeys and the browser can use them.
 * With passkeys, the email field also offers the person's passkeys in its autofill list, where the browser supports it;
 * the button stays for a phone or a security key. The social providers the app offers show as "Continue with …" buttons;
 * the provider's answer comes back to this page and is finished here. On an app set to codes, "Email me a code" takes the
 * place of the link: a code screen with the address partly hidden, a new code after 60 seconds and "Wrong email?". A
 * sign-in that needs a second step asks for it (an authenticator app, an email code, a text, a recovery code, or a way to
 * set up first). An expired password says a link to choose a new one is on its way. Other methods (company login) arrive
 * as new sign-in steps and join the same way.
 *
 * Login security: a suspended person is told so, with the app's support contact; a password found in a public data leak
 * is flagged after signing in (on Warn, with "Not now"), or must be replaced before signing in (on Refuse), through the
 * emailed link to set a new one.
 */
@Component({
	selector: 'bridge-sign-in-form',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		Alert,
		AuthFormWrapper,
		CheckYourEmail,
		DeviceSignIn,
		EmailCodeScreen,
		FieldError,
		LeakedPasswordStep,
		NgTemplateOutlet,
		PasskeyIcon,
		PasskeyOffer,
		PasswordInput,
		ProviderButtons,
		ReturnContinue,
		SecondStepForm,
		SocialButtons,
		Spinner,
		TermsNotice,
		WorkspaceChooser,
	],
	templateUrl: './sign-in-form.component.html',
})
export class SignInForm implements OnInit {
	/** Heading on the credentials step. @default the shared "Log in to your account" copy; `null` for none */
	readonly heading = input<string | null | undefined>(undefined);
	/** Replaces the heading on the credentials step only. */
	readonly headingSnippet = input<TemplateRef<unknown> | null | undefined>();
	/** Show the app's logo (from its App Properties in the dashboard) above the form. @default true; `false` when your page draws it itself */
	readonly showLogo = input(true);
	/** Show the sign-up link. @default whether the app's sign-in options allow sign-up */
	readonly showSignupLink = input<boolean | undefined>(undefined);
	readonly signupHref = input<string | undefined>(undefined);
	readonly showForgotPassword = input(true);
	readonly forgotPasswordHref = input<string | undefined>(undefined);
	/** Sign straight in to this workspace. */
	readonly workspace = input<string | undefined>(undefined);
	/** Called once signed in. Without it, the form goes to the return address. */
	readonly onSignIn = input<(() => void) | undefined>(undefined);
	readonly onError = input<((error: unknown) => void) | undefined>(undefined);
	/** Replaces the sign-up line under the form. */
	readonly footer = input<TemplateRef<unknown> | null | undefined>();
	readonly messages = input<BridgeMessages | undefined>(undefined);
	/**
	 * Draws the form for these sign-in options (as `signIn.options()` answers them) and asks Bridge for nothing: no
	 * options, no passkey wait, no provider return. A picture of the form, such as a dashboard's preview of the sign-in
	 * page; put it where nobody can use it (`inert`). @default none: the form asks Bridge for the app's options
	 */
	readonly preview = input<SignInOptions | undefined>(undefined);
	/** Classes for the form (bridge-svelte's `class`). */
	readonly klass = input<string | undefined>(undefined, { alias: 'class' });
	/** Inline style for the form (bridge-svelte's `style`). */
	readonly styleText = input<string | undefined>(undefined, { alias: 'style' });

	protected readonly t = useTranslator(() => this.messages());
	private readonly config = peekConfig();
	protected readonly authBase = this.config?.authBase ?? '/auth';
	private readonly router = inject(Router);

	protected readonly email = signal('');
	protected readonly password = signal('');
	protected readonly loading = signal(false);
	protected readonly failure = signal<string | null>(null);
	/** The kind of the last refusal: a suspended person also sees the app's support contact. */
	protected readonly failureKind = signal<string | null>(null);
	/** The password used is in a public data leak: on Warn signed in, then `then` goes on; on Refuse not signed in. */
	protected readonly leaked = signal<{ mode: 'warn' | 'refuse'; then: (() => void) | null } | null>(null);
	// Signed in on Warn with a leaked password: the page is held, so the app's own route guard does not move on first (TBP-85).
	private releaseHold: (() => void) | null = null;
	protected readonly notice = signal<string | null>(null);
	protected readonly linkSent = signal(false);
	protected readonly options = signal<SignInOptions | null>(null);
	/** Until the app's options are read (or could not be): the form is not drawn with guessed ways to sign in, which would show a
	    password field or leave out the providers for a moment (TBP-1083). A preview has its options from the start.
	    (`preview === undefined`, set in ngOnInit where `preview` is known.) */
	protected readonly optionsPending = signal(true);
	/** The app's people sign in with a username: the password form asks for it instead of the email. */
	protected readonly byUsername = computed(() => this.options()?.signInWith === 'username');
	protected readonly choice = signal<{ workspaces: readonly WorkspaceChoice[]; choose: (id: string) => Promise<SignInStep> } | null>(null);
	protected readonly settled = signal(false);
	/**
	 * Back from a social provider or a company's login (TBP-1060): one calm "Signing you in" from the first render until the
	 * answer is finished, never the form. A refusal brings the form back with its message.
	 */
	protected readonly returning = signal(typeof window !== 'undefined' && (readSocialReturn(window.location.hash) !== null || readCompanyReturn(window.location.hash) !== null));
	/** A finished sign-in whose return to the person's own machine waits for a click (a Continue button). */
	protected readonly heldBack = signal<string | null>(null);
	/** The right password that no longer meets the app's rules: a link to choose a new one was emailed. */
	protected readonly mustChoose = signal<'asked' | 'expired' | 'resent' | null>(null);
	/** On an app set to codes: the code emailed to sign in with, waiting to be typed. */
	protected readonly codeStep = signal<EmailCodeStep<SignInStep> | null>(null);
	/**
	 * Back from a provider that did not confirm the address, on an app set to codes (TBP-1064): the code Bridge emailed, typed here.
	 * Then the sign-up goes on as every provider's does (TBP-1068): the passkey offer when the app makes one, a workspace, the app.
	 */
	protected readonly providerCode = signal<{ step: SignUpCodeStep; provider: string | null } | null>(null);
	/** The second step, while it waits for its code or a number. */
	protected readonly second = signal<SecondStep | null>(null);
	/** A social sign-up whose address the provider did not confirm: the address Bridge emailed its own link to. */
	protected readonly checkEmail = signal<string | null>(null);
	/** Why the address is checked: the provider did not confirm it (TBP-1064). */
	protected readonly checkReason = signal<string | null>(null);
	protected readonly social = computed(() => this.options()?.social ?? []);
	protected readonly support = computed(() => (this.failureKind() === 'suspended' ? supportLink(this.options()?.supportContact) : null));
	/** A social sign-in found no account for the address: the provider, for a one-click "Create an account with …". */
	protected readonly noAccountWith = signal<SocialProvider | null>(null);
	private readonly PROVIDERS: readonly SocialProvider[] = ['google', 'linkedin', 'facebook', 'github', 'azure', 'apple'];
	/** A provider the person tried first was linked as this sign-in finished: shown once, before going on. */
	protected readonly linkedName = signal<string | null>(null);
	/** "Sign in with SSO": shown when the app has a company login on; asks only for the work email. */
	protected readonly companyOffered = computed(() => this.options()?.companyLogin === true);
	protected readonly ssoMode = signal(false);
	/** The finished step the "now connected" notice waits on: its Continue goes on with it (to the app, on the hosted page). */
	private afterLinked: SignInStep | null = null;

	protected readonly signUpShown = computed(() => this.showSignupLink() ?? this.options()?.signUp ?? true);
	protected readonly passwordOffered = computed(() => {
		const options = this.options();
		return options === null || options.methods.includes('password');
	});
	protected readonly linkOffered = computed(() => {
		const options = this.options();
		return options !== null && options.methods.includes('magicLink');
	});
	/** The app proves addresses with a code, not a link: "Email me a code". */
	protected readonly codeOffered = computed(() => this.linkOffered() && emailConfirmationOf(this.options()) === 'code');
	protected readonly passkeySupported = signal(false);
	/** Signed in: a passkey is offered before going on, when Bridge says so (TBP-536). */
	protected readonly offering = signal(false);
	protected readonly passkeysOffered = computed(() => {
		const options = this.options();
		return this.passkeySupported() && options !== null && options.methods.includes('passkeys');
	});
	private readonly passkeyHandOverTo = (error: unknown) => passkeyHandOver(error);
	protected readonly emailAutocomplete = computed(() => (this.passkeysOffered() ? 'username webauthn' : 'username'));
	private autofillStarted = false;
	private destroyed = false;
	/** This form, as the owner of the page's one autofill wait (TBP-1103). */
	private readonly autofillMark = {};

	/**
	 * What blocks the form, under each field (TBP-1085, TBP-1103): our own messages, never the browser's bubble. A message
	 * shows while the field still holds what was checked; typing in the field clears it.
	 */
	private readonly checks = new FieldChecks();
	/** The email and password form, whose email field the "Email me a code / link" row under it checks. */
	private readonly passwordFormRef = viewChild<ElementRef<HTMLFormElement>>('passwordForm');
	protected readonly emailProblem = computed(() => this.checks.of('email', this.email()));
	protected readonly passwordProblem = computed(() => this.checks.of('password', this.password()));

	// TBP-998: the workspace requires sign-in by code. Read without the newer auth-core's type, so an older one still compiles:
	// it gives no reason, and the second step's own email screen is shown, which works the same.
	protected readonly workspaceCode = computed(() => {
		const second = this.second();
		return second !== null && (second as { readonly reason?: unknown }).reason === 'workspace_code';
	});

	// TBP-996: what the credentials step shows after its email form, and whether the one "or" sits between them.
	protected readonly stepOpen = computed(() => !this.linkSent() && !this.ssoMode());
	protected readonly emailFormShown = computed(() => this.stepOpen() && (this.passwordOffered() || this.linkOffered()));
	protected readonly passkeyButton = computed(() => this.stepOpen() && this.passkeysOffered());
	protected readonly linkButton = computed(() => this.stepOpen() && this.passwordOffered() && this.linkOffered());
	protected readonly companyButton = computed(() => this.stepOpen() && this.companyOffered());
	protected readonly socialButtons = computed(() => this.stepOpen() && this.social().length > 0);
	// TBP-1216: "Sign in with your phone", as the app chose to show it. A TV-like screen opens on the code (`option`), `only`
	// shows no form; on the way to the code page, or signing in for another app's request, the form as usual.
	protected readonly phoneMode = computed(() => phoneSignInOf(this.options()));
	private readonly tvLike = signal(false);
	/** A phone-sized screen: the button is not shown there (the phone is what approves). */
	private readonly phoneSized = signal(false);
	/** Opened or closed by the person; null: as the page opens. */
	protected readonly phoneOpen = signal<boolean | null>(emailChosen() ? false : null);
	private readonly opening = computed(() =>
		firstView(this.phoneMode(), { tvLike: this.tvLike(), toCodePage: isCodePage(readReturnTo(location.href, this.config?.returnToParam), this.authBase), forRequest: this.config?.signInRequests === true }),
	);
	protected readonly phoneShown = computed(() => this.preview() === undefined && (this.phoneOpen() ?? this.opening() === 'code'));
	protected readonly phoneButton = computed(
		() =>
			this.stepOpen() &&
			!this.phoneSized() &&
			(this.preview() !== undefined ? this.phoneMode() === 'option' || this.phoneMode() === 'only' : this.opening() === 'form-with-button' || (this.opening() === 'code' && this.phoneMode() === 'option')),
	);
	protected readonly buttonsShown = computed(
		() => this.phoneButton() || this.passkeyButton() || this.linkButton() || this.companyButton() || this.socialButtons() || (this.noAccountWith() !== null && this.options()?.signUp !== false && !this.linkSent()),
	);

	constructor() {
		// While a sign-in is under way here, or its "now connected" notice shows, the person is signed in already: the page
		// stays until the form itself goes on (the guard would otherwise leave it for the app before the notice is read).
		// Held while signing in, while a provider now connected is said, and while a passkey is offered (TBP-536).
		effect(() => holdSignInPage(this.loading() || this.linkedName() !== null || this.offering()));

		afterNextRender(() => {
			// A preview (TBP-1083): the given options, the passkey button where they offer passkeys, and nothing asked or started.
			const preview = this.preview();
			if (preview !== undefined) {
				this.options.set(preview);
				this.passkeySupported.set(preview.methods.includes('passkeys'));
				return;
			}
			this.mount();
		});
		afterNextRender(() => {
			this.tvLike.set(isTvLike());
			const small = typeof window.matchMedia === 'function' ? window.matchMedia('(max-width: 40rem)') : null;
			this.phoneSized.set(small?.matches === true);
			const changed = () => this.phoneSized.set(small?.matches === true);
			small?.addEventListener?.('change', changed);
			this.destroyRef.onDestroy(() => small?.removeEventListener?.('change', changed));
		});

		this.destroyRef.onDestroy(() => {
			this.releaseHold?.();
			this.releaseHold = null;
			holdSignInPage(false);
			this.destroyed = true;
			// An autofill wait must not outlive the form; a wait another form owns now is left alone (TBP-1103).
			if (autofillOwner === this.autofillMark) {
				autofillOwner = null;
				void getBridge().passkeys.cancel();
			}
		});
	}

	private readonly destroyRef = inject(DestroyRef);

	ngOnInit(): void {
		const preview = this.preview();
		this.optionsPending.set(preview === undefined);
		// A preview has its options from the start: drawn with them at once.
		if (preview !== undefined) this.options.set(preview);
	}

	/**
	 * Waits for the person to pick a passkey from the email field's autofill list. A closed list is not an error.
	 * One wait per page (TBP-1103): a form gone before its options arrived starts none, the newest form owns the wait (the
	 * browser ends an older one itself), and a form that goes away ends only a wait it owns.
	 */
	private async startAutofill(): Promise<void> {
		const bridge = getBridge();
		if (this.autofillStarted || this.destroyed) return;
		this.autofillStarted = true;
		if (!(await bridge.passkeys.autofillSupported()) || this.destroyed) return;
		autofillOwner = this.autofillMark;
		const workspace = this.workspace();
		try {
			await this.follow(await bridge.passkeys.signIn({ autofill: true, ...(workspace ? { workspace } : {}) }));
		} catch (error) {
			// Bridge's own page cannot offer a passkey (it belongs to the app's page): waiting for the list ends quietly.
			// A browser that refuses the app's passkey domain on this page (related origins it does not support) waits quietly too.
			if (!isBridgeError(error, 'cancelled') && !isBridgeError(error, 'origin-not-allowed') && this.passkeyHandOverTo(error) === null) this.fail(error);
		}
	}

	/** bridge-svelte's onMount after the preview's early return. */
	private mount(): void {
		const t = this.t();
		// Why the last session ended: told by the client as it happened, or read from the session on a fresh page.
		const now = get(session);
		const ended = takeEndedReason() ?? (now.status === 'signed-out' ? now.reason : null);
		if (ended === 'session-ended') this.notice.set(t('session.ended'));
		if (ended === 'access-removed') this.notice.set(t('session.accessRemoved'));
		// The workspace asks for a second step now (TBP-1078): said so, and the sign-in asks for it, or to set one up.
		if (ended === 'second-step-required') this.notice.set(t('session.secondStepRequired'));
		const bridge = getBridge();
		// Back from the company's login, or sent by its portal to start one: finished, or started, here.
		const company = takeCompanyReturn();
		if (company !== null) {
			this.loading.set(true);
			('start' in company
				? bridge.companyLogin.start({ connection: company.start }).then((url) => {
						this.settled.set(true);
						location.assign(url);
					})
				: bridge.companyLogin.finish(company).then((step) => {
						if (!step.done) this.returning.set(false);
						return step.done === false && step.next === 'link_required' ? this.linkFirst(step) : this.follow(step);
					})
			)
				.catch((error: unknown) => {
					this.returning.set(false);
					this.fail(error);
				})
				.finally(() => this.loading.set(false));
		}
		// Back from a social provider: its answer finishes here, in the browser that started.
		const answer = takeSocialReturn();
		if (answer !== null) {
			this.loading.set(true);
			const provider = takeSocialProvider();
			bridge.social
				.finish(answer)
				.then((step) => {
					if (step.done === false && step.next === 'verify_code') {
						this.returning.set(false);
						this.providerCode.set({ step, provider });
						return;
					}
					// A step to take here (a workspace, a second step, an email check): the calm state gives way to it.
					if (!step.done) this.returning.set(false);
					if (step.done === false && step.next === 'verify_email' && provider !== null) this.checkReason.set(this.t()('code.providerCheck', { provider: providerName(provider) }));
					return this.follow(step);
				})
				.catch((error: unknown) => {
					this.returning.set(false);
					if (isBridgeError(error, 'cancelled')) this.notice.set(this.t()('passkey.cancelled'));
					// No account for the address: one click makes one with the same provider, when the app takes sign-ups.
					else if (isBridgeError(error) && error.code === 'no_account' && this.PROVIDERS.includes(error.reason as SocialProvider)) {
						this.noAccountWith.set(error.reason as SocialProvider);
						this.notice.set(this.t()('social.noAccount'));
					} else this.fail(error);
				})
				.finally(() => this.loading.set(false));
		}
		bridge.signIn
			.options()
			.then(async (found) => {
				this.options.set(found);
				// Bridge's own page, opened for an app whose users sign in in the app, with no sign-in request: on to the app's
				// sign-in page. A request (an app, a program, an assistant) is always signed in here.
				// Back from a company's login or a social provider, the request this page signs in for is held at Bridge with the
				// answer (the page no longer holds it): the finish goes on here, never sent to the app's own sign-in page meanwhile.
				if (this.config?.signInRequests && company === null && answer === null) {
					const away = hostedPageRedirect(found, location.href, (await bridge.request.current()) !== null);
					if (away !== null) {
						this.settled.set(true);
						location.replace(away);
						return;
					}
				}
				if (!found.methods.includes('passkeys')) return;
				this.passkeySupported.set(await bridge.passkeys.supported());
				if (this.passkeySupported()) void this.startAutofill();
			})
			.catch(() => undefined)
			.finally(() => this.optionsPending.set(false));
	}

	/** Signs in with a passkey from the browser's dialog: a phone, a security key, or this device. */
	protected async signInWithPasskey(): Promise<void> {
		if (this.loading()) return;
		this.failure.set(null);
		this.notice.set(null);
		this.loading.set(true);
		const email = this.email();
		const workspace = this.workspace();
		try {
			await this.follow(await getBridge().passkeys.signIn({ ...(email.trim() ? { email: email.trim() } : {}), ...(workspace ? { workspace } : {}) }));
		} catch (error) {
			const options = this.options();
			if (isBridgeError(error, 'cancelled')) this.notice.set(this.t()('passkey.cancelled'));
			// On Bridge's own page a passkey belongs to the app's sign-in page: the person is taken there.
			else if (continueOnAppPage(error)) this.notice.set(this.t()('passkey.handover'));
			// Bridge's page with related origins (TBP-873) in a browser that does not support them (Firefox): the browser refuses
			// the app's passkey domain here, and the person goes on to the app's own sign-in page, as without them.
			else if (isBridgeError(error, 'origin-not-allowed') && this.config?.signInRequests && options?.signIn?.url && /^https:\/\//.test(options.signIn.url)) {
				this.notice.set(this.t()('passkey.handover'));
				location.assign(options.signIn.url);
			} else this.fail(error);
		} finally {
			this.loading.set(false);
		}
	}

	/**
	 * Signed in. Where the app offers passkeys, Bridge is asked first whether to offer one (TBP-536); then on. Asked here,
	 * while the step the person is on still shows, so nothing comes in between when there is nothing to offer (TBP-1060).
	 */
	protected async finish(): Promise<void> {
		if (!this.offering() && this.options()?.passkeyOffer !== undefined && this.passkeySupported()) {
			const offer = await getBridge()
				.passkeys.offer()
				.catch(() => null);
			if (offer !== null && (offer.offer || offer.automatic)) {
				this.offering.set(true);
				return;
			}
		}
		await this.goOn();
	}

	/** The way into the app once signed in: until it has opened, a workspace list keeps its chosen row busy (TBP-1060). */
	private leaving: Promise<void> | null = null;

	protected goOn(): Promise<void> {
		this.offering.set(false);
		this.settled.set(true);
		const onSignIn = this.onSignIn();
		if (onSignIn) {
			onSignIn();
			return Promise.resolve();
		}
		const back = readReturnTo(location.href, this.config?.returnToParam);
		// Settled either way: a navigation the guard starts meanwhile (signed in on the sign-in page) may replace this one.
		this.leaving = this.router
			.navigateByUrl(back ?? this.config?.afterSignIn ?? '/')
			.then(() => undefined)
			.catch(() => undefined);
		return this.leaving;
	}
	protected readonly goOnFn = () => void this.goOn();

	private fail(error: unknown): void {
		this.failureKind.set(isBridgeError(error) ? error.kind : null);
		this.onError()?.(error);
		// The password was right but is in a public leak, on Refuse: no session; a new password is the way on.
		if (isBridgeError(error, 'password-change-required') && this.email().trim() !== '') {
			this.failure.set(null);
			this.leaked.set({ mode: 'refuse', then: null });
			return;
		}
		this.failure.set(errorMessage(error, this.t(), 'login.error.invalidCredentials'));
	}

	/** Sends the browser to the company's login: by the work email typed, or for a workspace that requires it. */
	private async startCompany(input: { email: string } | { workspace: string }): Promise<void> {
		if (this.loading()) return;
		this.failure.set(null);
		this.notice.set(null);
		this.loading.set(true);
		try {
			const url = await getBridge().companyLogin.start(input);
			this.settled.set(true);
			location.assign(url);
		} catch (error) {
			if (isBridgeError(error) && error.code === 'no_company_login') this.failure.set(this.t()('company.none'));
			else this.fail(error);
		} finally {
			this.loading.set(false);
		}
	}

	/** An account already holds the address: sign in the usual way once, and the company's login is linked then. */
	private linkFirst(step: CompanyLinkRequired): void {
		this.second.set(null);
		this.choice.set(null);
		this.ssoMode.set(false);
		this.email.set(step.email);
		this.notice.set(this.t()('company.linkFirst', { company: step.name }));
	}

	private async follow(step: SignInStep): Promise<void> {
		// Signed in with a password from a public leak, on Warn: offer to change it before going on.
		if (step.done && step.passwordLeaked === true && this.leaked() === null) {
			this.releaseHold?.();
			this.releaseHold = holdForLeak();
			this.second.set(null);
			this.choice.set(null);
			this.leaked.set({ mode: 'warn', then: () => void this.followAfterLeak(step) });
			return;
		}
		await this.followAfterLeak(step);
	}
	protected readonly followFn = (next: SignInStep) => void this.follow(next);

	private async followAfterLeak(step: SignInStep): Promise<void> {
		this.leaked.set(null);
		this.releaseHold?.();
		this.releaseHold = null;
		// A provider the person tried first is now linked to this account: said once, before anything else.
		if (step.done && step.linked !== undefined && this.afterLinked === null) {
			// Said once as a notice where the person goes on to, not a page with Continue (TBP-1055). The hosted page's
			// hand-off to another app keeps the page: the notice would not reach the app there.
			this.afterLinked = step;
			if (step.handoff !== undefined) {
				this.linkedName.set(step.linked.name);
				return;
			}
			showNotice(this.t()('social.linked', { provider: step.linked.name }));
		}
		const held = heldReturn(step);
		if (held !== null) {
			this.heldBack.set(held);
			this.settled.set(true);
		} else if (handOff(step)) {
			this.settled.set(true);
		} else if (step.done) {
			await this.finish();
		} else if (step.next === 'verify_email') {
			this.second.set(null);
			this.choice.set(null);
			this.checkEmail.set(step.email);
		} else if (step.next === 'workspace') {
			this.second.set(null);
			this.choice.set({ workspaces: step.workspaces, choose: step.choose });
		} else {
			this.choice.set(null);
			this.second.set(step as SecondStep);
		}
	}

	/** "Continue" on the "now connected" notice. */
	protected linkedContinue(): void {
		this.linkedName.set(null);
		const step = this.afterLinked;
		if (step === null) void this.finish();
		else void this.followAfterLeak(step);
	}

	/**
	 * Reads what the fields hold (a browser that filled saved details in may not have told the page yet) and checks them.
	 * Answers whether the form may be sent; if not, the messages show and the cursor is on the first field to fix.
	 */
	private checkFields(form: HTMLFormElement, fields: { password?: boolean } = {}): boolean {
		this.email.set(fieldValue(form, 'email') ?? this.email());
		if (fields.password) this.password.set(fieldValue(form, 'password') ?? this.password());
		const email = this.email();
		const password = this.password();
		const t = this.t();
		const username = this.byUsername() && fields.password === true;
		return this.checks.check(
			form,
			{
				email: !email.trim() ? t(username ? 'form.usernameMissing' : 'form.emailMissing') : !username && !looksLikeEmail(email) ? t('profile.email.invalid') : undefined,
				password: fields.password && !password ? t('form.passwordMissing') : undefined,
			},
			{ email, password },
		);
	}

	protected async submit(event: Event): Promise<void> {
		event.preventDefault();
		if (this.loading()) return;
		if (!this.checkFields(event.currentTarget as HTMLFormElement, { password: true })) return;
		this.failure.set(null);
		this.failureKind.set(null);
		this.notice.set(null);
		this.loading.set(true);
		const email = this.email();
		const workspace = this.workspace();
		try {
			await this.follow(await getBridge().signIn.start({ ...(this.byUsername() ? { email: '', username: email.trim() } : { email: email.trim() }), password: this.password(), ...(workspace ? { workspace } : {}) }));
		} catch (error) {
			// The password is right, but the app's rules changed: a link to choose a new one is on its way.
			// An expired password says so; either way the link is on its way.
			if (isPasswordChangeRequired(error)) this.mustChoose.set(isPasswordExpired(error) ? 'expired' : 'asked');
			else this.fail(error);
		} finally {
			this.loading.set(false);
		}
	}

	/** Sends the link to choose a new password again. The answer is the same whether or not the address has an account. */
	protected async resendChoose(): Promise<void> {
		const email = this.email();
		if (this.loading() || !email.trim()) return;
		this.loading.set(true);
		try {
			await getBridge().password.forgot(email.trim(), { username: this.byUsername() });
			this.mustChoose.set('resent');
		} catch (error) {
			this.fail(error);
		} finally {
			this.loading.set(false);
		}
	}

	/** Asks for a sign-in link to the address typed. The answer is the same whether or not it has an account. */
	protected async sendLink(event?: Event): Promise<void> {
		event?.preventDefault();
		if (this.loading()) return;
		// The form's own Enter or button checks its field. The "Email me a code / link" row under the password form checks that
		// form's email field, and says under it what is missing: the row is never greyed out waiting for an address (TBP-1284,
		// as TBP-1103 for the submit buttons: a browser that filled the field in may not have told the page yet).
		const form = event?.currentTarget instanceof HTMLFormElement ? event.currentTarget : (this.passwordFormRef()?.nativeElement ?? null);
		if (form ? !this.checkFields(form) : !this.email().trim()) return;
		this.failure.set(null);
		this.notice.set(null);
		this.loading.set(true);
		const email = this.email();
		try {
			if (this.codeOffered()) this.codeStep.set(await getBridge().emailCode.request(email.trim()));
			else {
				await getBridge().magicLink.start(email.trim());
				this.linkSent.set(true);
			}
		} catch (error) {
			this.fail(error);
		} finally {
			this.loading.set(false);
		}
	}

	protected readonly choose = async (id: string): Promise<void> => {
		const choice = this.choice();
		if (choice === null) return;
		// A workspace that requires its company login: this sign-in goes through it for that workspace.
		if (choice.workspaces.find((each) => each.id === id)?.needs === 'required_connection') {
			this.choice.set(null);
			await this.startCompany({ workspace: id });
			return;
		}
		try {
			await this.follow(await choice.choose(id));
			// Going on into the app (or handed to it): the list stays with its row busy until the app's page replaces it, never
			// a blank page with a spinner in between (TBP-1060). Whichever navigation gets there, this page is left.
			if (this.settled()) {
				await this.leaving;
				await new Promise<void>(() => {});
			}
		} catch (error) {
			this.choice.set(null);
			this.fail(error);
		}
	};

	/** The SSO form's Enter or button. */
	protected submitSso(event: Event): void {
		event.preventDefault();
		if (!this.loading() && this.checkFields(event.currentTarget as HTMLFormElement)) void this.startCompany({ email: this.email().trim() });
	}

	protected ssoBack(): void {
		this.ssoMode.set(false);
		this.failure.set(null);
		this.checks.clear();
	}

	protected openSso(): void {
		this.ssoMode.set(true);
		this.failure.set(null);
		this.notice.set(null);
		this.checks.clear();
	}

	/** The passkey-only form's Enter. */
	protected submitPasskey(event: Event): void {
		event.preventDefault();
		showPressed(event.currentTarget as HTMLFormElement);
		void this.signInWithPasskey();
	}

	protected openPhone(): void {
		if (this.preview() === undefined) this.phoneOpen.set(true);
	}

	protected readonly useEmail = () => {
		chooseEmail();
		this.phoneOpen.set(false);
	};

	protected readonly providerError = (message: string, error: unknown) => {
		this.failure.set(message);
		this.onError()?.(error);
	};

	protected readonly leakedNotNow = () => this.leaked()?.then?.();

	protected readonly carryEmail = () => carryEmail(this.email());

	// TBP-1064: the provider did not confirm the address, so it is checked once, by the app's own code, right here.
	protected readonly providerVerify = async (code: string): Promise<void> => {
		const providerCode = this.providerCode();
		if (providerCode === null) return;
		// Held while it finishes, as a provider's return is: the app's own guard must not move on before the passkey offer.
		this.loading.set(true);
		try {
			const next = await providerCode.step.verify(code);
			this.providerCode.set(null);
			await this.follow(next);
		} finally {
			this.loading.set(false);
		}
	};
	protected readonly providerResend = async (): Promise<number> => {
		const providerCode = this.providerCode();
		if (providerCode === null) return 60;
		const step = await providerCode.step.resend();
		this.providerCode.set({ ...providerCode, step });
		return step.resendIn;
	};
	protected readonly providerBack = () => this.providerCode.set(null);
	protected providerReason(provider: string | null): string | null {
		return provider === null ? null : this.t()('code.providerCheck', { provider: providerName(provider) });
	}

	protected readonly codeVerify = async (code: string): Promise<void> => {
		const codeStep = this.codeStep();
		if (codeStep === null) return;
		const next = await codeStep.verify(code);
		this.codeStep.set(null);
		await this.follow(next);
	};
	protected readonly codeResend = async (): Promise<number> => {
		const codeStep = this.codeStep();
		if (codeStep === null) return 60;
		const next = await codeStep.resend();
		this.codeStep.set(next);
		return next.resendIn;
	};
	protected readonly codeBack = () => this.codeStep.set(null);

	// TBP-998: the workspace requires sign-in by code: the code screen a sign-in by code shows, not the second step's.
	protected readonly workspaceVerify = async (code: string): Promise<void> => {
		const second = this.second();
		if (second === null || second.next !== 'second_step') return;
		await this.follow(await second.verify(code));
	};
	protected readonly workspaceResend = async (): Promise<number> => {
		const second = this.second();
		if (second === null || second.next !== 'second_step') return 60;
		const next = await second.resend();
		await this.follow(next);
		return next.done === false && next.next === 'second_step' ? (next.resendIn ?? 60) : 60;
	};
	protected readonly secondBack = () => this.second.set(null);

	/** The second step that asks (not sets up), for the workspace code screen. */
	protected asking(second: SecondStep): Extract<SecondStep, { next: 'second_step' }> | null {
		return second.next === 'second_step' ? second : null;
	}

	protected valueOf(event: Event): string {
		return (event.target as HTMLInputElement).value;
	}
}
