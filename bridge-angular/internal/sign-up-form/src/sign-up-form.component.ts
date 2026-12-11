import { afterNextRender, ChangeDetectionStrategy, ChangeDetectorRef, Component, computed, DestroyRef, inject, Injector, input, linkedSignal, signal, type TemplateRef } from '@angular/core';
import { Router } from '@angular/router';
import { emailConfirmationOf, hostedPageRedirect, isBridgeError, type SignInOptions, type SignInStep, type SignUpCodeStep, type SignUpFields, type WorkspaceChoice } from '@nebulr-group/bridge-auth-core';
import {
	botAnswer,
	errorMessage,
	FieldChecks,
	fieldValue,
	getBridge,
	handOff,
	heldReturn,
	looksLikeEmail,
	onSignUpFinished,
	passwordHintOf,
	peekConfig,
	session,
	useTranslator,
	type BridgeMessages,
} from '@nebulr-group/bridge-angular/internal/core';
import { Alert } from '@nebulr-group/bridge-angular/internal/alert';
import { AuthFormWrapper } from '@nebulr-group/bridge-angular/internal/auth-form-wrapper';
import { BotCheck } from '@nebulr-group/bridge-angular/internal/bot-check';
import { EmailCodeScreen } from '@nebulr-group/bridge-angular/internal/email-code-screen';
import { FieldError } from '@nebulr-group/bridge-angular/internal/field-error';
import { PasswordHint } from '@nebulr-group/bridge-angular/internal/password-hint';
import { PasswordInput } from '@nebulr-group/bridge-angular/internal/password-input';
import { PasswordStrength } from '@nebulr-group/bridge-angular/internal/password-strength';
import { ReturnContinue } from '@nebulr-group/bridge-angular/internal/return-continue';
import { SecondStepForm } from '@nebulr-group/bridge-angular/internal/second-step-form';
import { SocialButtons } from '@nebulr-group/bridge-angular/internal/social-buttons';
import { Spinner } from '@nebulr-group/bridge-angular/internal/spinner';
import { TermsNotice } from '@nebulr-group/bridge-angular/internal/terms-notice';
import { WorkspaceChooser } from '@nebulr-group/bridge-angular/internal/workspace-chooser';
import { NgTemplateOutlet } from '@angular/common';
import { NumbersOnly } from './numbers-only.directive';

/** Where a visit came from: campaign tags as strings, and the visitor's marketing consent (auth-core's sign-up attribution). */
export interface SignUpAttribution {
	readonly first: Readonly<Record<string, string>>;
	readonly last?: Readonly<Record<string, string>>;
	readonly marketingConsent: boolean;
}

type OwnField = SignUpFields['own'][number];
type SecondStep = Extract<SignInStep, { next: 'second_step' } | { next: 'second_step_setup' }>;

/**
 * Sign up with email and password. Nothing is made until the person proves the address: Bridge emails a link to the app's
 * verify-email page, which finishes the sign-up in this browser and signs in in the tab the link opened. This tab is told,
 * and goes on signed in too (or, when the session lives in that tab only, says so). The answer is the same whether or not
 * the address already has an account, so the form never says which.
 *
 * On an app set to codes, the form asks for the address (and names) first: Bridge emails a six-digit code, typed here on a
 * code screen, and then, when the app takes passwords, the person chooses one against the app's checklist. The sign-up
 * finishes signed in, in this tab.
 *
 * Passkey first (TBP-862): on an app with passkeys, in a browser that can make them, the step after the code is "Create a
 * passkey", with "Set a password instead" underneath (or, on an app without passwords, going on without one). A passkey
 * made here is the account's only credential: no password at all. Where the browser cannot make passkeys, the password is
 * asked as before.
 *
 * With `invite`, it signs the person up from an invite instead: the invite's link proved the address, so there is no email
 * field and no email to wait for, and the person lands signed in, in the inviting workspace.
 *
 * Login security: when the app's sign-up protection is on Block, the form runs the invisible bot check (Cloudflare
 * Turnstile) and sends its answer; it also sends how long the form took and a field people never see, which Bridge scores
 * on its servers. A password from a public data leak is refused, or on Warn taken once the person confirms. A meter shows
 * how strong the password is, never "strong" for one the app's rules refuse.
 */
@Component({
	selector: 'bridge-sign-up-form',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		Alert,
		AuthFormWrapper,
		BotCheck,
		EmailCodeScreen,
		FieldError,
		NgTemplateOutlet,
		NumbersOnly,
		PasswordHint,
		PasswordInput,
		PasswordStrength,
		ReturnContinue,
		SecondStepForm,
		SocialButtons,
		Spinner,
		TermsNotice,
		WorkspaceChooser,
	],
	templateUrl: './sign-up-form.component.html',
})
export class SignUpForm {
	readonly heading = input<string | null | undefined>(undefined);
	readonly headingSnippet = input<TemplateRef<unknown> | null | undefined>();
	/** Show the app's logo (from its App Properties in the dashboard) above the form. `false` when your page draws it itself. */
	readonly showLogo = input(true);
	/** Ask for first and last name. */
	readonly showNameFields = input(true);
	/** The new person's own workspace: `true` makes one with no name yet, `'ask'` asks for its name, `false` makes none. */
	readonly workspace = input<boolean | 'ask'>(true);
	/** An invite's token: sign the person up from the invite. The address is the invite's, so no email field is shown and no email is sent. */
	readonly invite = input<string | undefined>(undefined);
	/** With `invite`: called once signed in. Without it, the page goes to `auth.afterSignIn`. */
	readonly onSignIn = input<(() => void) | undefined>(undefined);
	readonly showLoginLink = input(true);
	readonly loginHref = input<string | undefined>(undefined);
	/**
	 * Where the visit came from, sent with the sign-up for your sign-up reports: campaign tags and the visitor's marketing
	 * consent. A function is read when the form is sent. Leave out for none.
	 */
	readonly attribution = input<SignUpAttribution | (() => SignUpAttribution | undefined) | undefined>(undefined);
	/**
	 * The sign-in request this page answers for a CLI or an assistant being connected, if any (a function is read when the
	 * form is sent). The address is then proved by an emailed code typed here, whatever the app's emails carry, so the
	 * sign-up works whichever device reads the email; the request is approved after, as before. Leave out for none.
	 */
	readonly connectRequest = input<string | (() => string | undefined | null) | undefined>(undefined);
	/**
	 * The plan the new workspace starts on, by its key: a plan-specific sign-up link. Bridge applies it when the app offers
	 * that plan, and otherwise ignores it. Default: the page address's `signupPlan` (or `plan`), if any.
	 */
	readonly plan = input<string | undefined>(undefined);
	/**
	 * With a plan, which of its prices: its currency (`EUR`) and interval (`month`), both or neither. Default: the page
	 * address's `signupCurrency` (or `currency`) and `signupRecurrenceInterval` (or `recurrenceInterval`).
	 */
	readonly currency = input<string | undefined>(undefined);
	readonly interval = input<'day' | 'week' | 'month' | 'year' | undefined>(undefined);
	/** Called once the email is sent. */
	readonly onSent = input<((email: string) => void) | undefined>(undefined);
	readonly onError = input<((error: unknown) => void) | undefined>(undefined);
	readonly footer = input<TemplateRef<unknown> | null | undefined>();
	/**
	 * Whether the password strength meter shows under the new password (TBP-1086). Default true; the app's own setting
	 * (Bridge's `passwordStrength`, sent as `password.strengthMeter`) can hide it too. Leave it out with `false`, or place the
	 * PasswordStrength component yourself.
	 */
	readonly passwordStrength = input(true);
	readonly messages = input<BridgeMessages | undefined>(undefined);
	/**
	 * Draws the form for these sign-in options (as `signIn.options()` answers them) and asks Bridge for nothing: no options,
	 * no passkey wait, no provider return. A picture of the form, such as a dashboard's preview of the sign-in page; put it
	 * where nobody can use it (`inert`). Default: none, the form asks Bridge for the app's options.
	 */
	readonly preview = input<SignInOptions | undefined>(undefined);
	/** With `preview`: the fields the sign-up asks, as `signUp.fields()` answers them. Default: first and last name, optional. */
	readonly previewFields = input<SignUpFields | undefined>(undefined);
	/** Classes for the form's element (bridge-svelte's `class`). */
	readonly klass = input<string | undefined>(undefined, { alias: 'class' });
	/** Inline style for the form's element (bridge-svelte's `style`). */
	readonly styleText = input<string | undefined>(undefined, { alias: 'style' });

	protected readonly t = useTranslator(() => this.messages());
	private readonly router = inject(Router);
	private readonly injector = inject(Injector);
	private readonly changes = inject(ChangeDetectorRef);

	private attributionOf(): { attribution?: SignUpAttribution } {
		const attribution = this.attribution();
		const given = typeof attribution === 'function' ? attribution() : attribution;
		return given === undefined ? {} : { attribution: given };
	}

	private connectRequestOf(): { connectRequest?: string } {
		const connectRequest = this.connectRequest();
		const given = typeof connectRequest === 'function' ? connectRequest() : connectRequest;
		return typeof given === 'string' && given !== '' ? { connectRequest: given } : {};
	}

	/** The plan to sign up for: the `plan` input, else the address's `signupPlan` or `plan`, as plan-specific links name it. */
	private planOf(): { plan?: string; currency?: string; interval?: 'day' | 'week' | 'month' | 'year' } {
		const params = new URL(location.href).searchParams;
		const chosen = this.plan() ?? params.get('signupPlan') ?? params.get('plan') ?? '';
		if (chosen === '') return {};
		const money = this.currency() ?? params.get('signupCurrency') ?? params.get('currency') ?? '';
		const every = (this.interval() ?? params.get('signupRecurrenceInterval') ?? params.get('recurrenceInterval') ?? '').toLowerCase();
		const known = (['day', 'week', 'month', 'year'] as const).find((each) => each === every);
		return money === '' || known === undefined ? { plan: chosen } : { plan: chosen, currency: money, interval: known };
	}
	private readonly config = peekConfig();
	protected readonly authBase = this.config?.authBase ?? '/auth';
	/** The sign-in page as an address, with this page's query (a hosted sign-in's request): where a provider's answer is finished. */
	protected signInPage(): string {
		const here = new URL(location.href);
		const at = new URL(this.loginHref() ?? `${this.authBase}/sign-in`, here.href);
		if (at.search === '') at.search = here.search;
		return `${at.origin}${at.pathname}${at.search}`;
	}

	protected readonly email = signal('');
	protected readonly password = signal('');
	protected readonly firstName = signal('');
	protected readonly lastName = signal('');
	protected readonly workspaceName = signal('');
	protected readonly loading = signal(false);
	protected readonly failure = signal<string | null>(null);
	protected readonly sentTo = signal<string | null>(null);
	protected readonly options = signal<SignInOptions | null>(null);
	/** Until the app's options are read (or could not be): the form is not drawn with guessed fields, which would show a password
	    field to a code app or leave out the providers for a moment (TBP-1083). An invite and a preview are drawn at once. */
	protected readonly optionsPending = linkedSignal(() => this.preview() === undefined && !this.invite());
	/** The bot check's answer, when the app asks for one; a new one is made after each sign-up sent. */
	protected readonly bot = botAnswer();
	protected readonly botRound = signal(0);
	// A preview loads no bot check: it is invisible on the page, and the preview starts nothing.
	protected readonly botCheck = computed(() => (this.invite() || this.preview() !== undefined ? undefined : this.options()?.botCheck));
	/** A field people never see: a script that fills in every field fills it in too. */
	protected readonly website = signal('');
	private openedAt = Date.now();
	/** The password Bridge said is in a public leak, on Warn: the person may use it anyway. */
	private readonly leakedFor = signal<string | null>(null);
	protected readonly confirmLeak = computed(() => this.leakedFor() !== null && this.leakedFor() === this.password());
	// The app's user fields: which built-in ones the form asks, and the app's own that are on. Until read: as before.
	protected readonly fields = signal<SignUpFields | null>(null);
	protected readonly username = signal('');
	protected readonly phoneNumber = signal('');
	protected readonly ownValues = signal<Record<string, string>>({});
	protected readonly asked = computed(() => this.fields()?.builtIn ?? { firstName: 'optional', lastName: 'optional', username: 'off', phoneNumber: 'off' });
	protected readonly askFirst = computed(() => this.showNameFields() && this.asked().firstName !== 'off');
	protected readonly askLast = computed(() => this.showNameFields() && this.asked().lastName !== 'off');
	/** What each own field takes: the right keypad on a phone; numbers only as typed (numbersOnly); never type="number" (its spinner). */
	protected inputOf(type: OwnField['type']): { type: string; inputmode?: 'numeric' | 'decimal' } {
		return type === 'integer' ? { type: 'text', inputmode: 'numeric' } : type === 'number' ? { type: 'text', inputmode: 'decimal' } : type === 'email' ? { type: 'email' } : type === 'phone' ? { type: 'tel' } : { type: 'text' };
	}
	/** An own field's label as the app's developer typed it, starting with a capital (TBP-1085): "size" shows as "Size". */
	protected labelOf(field: OwnField): string {
		const label = (field.userLabel || field.label).trim();
		return label.charAt(0).toLocaleUpperCase() + label.slice(1);
	}
	/** Our own check of an own field's value (TBP-1085); Bridge checks it again. */
	private ownProblem(field: OwnField): string | undefined {
		const t = this.t();
		const label = this.labelOf(field);
		const raw = this.ownValues()[field.label] ?? '';
		if (field.type === 'boolean') return field.asked === 'required' && raw !== 'true' ? t('form.fieldMissing', { label }) : undefined;
		const value = raw.trim();
		if (value === '') return field.asked === 'required' ? t('form.fieldMissing', { label }) : undefined;
		if (field.type === 'integer' && !/^-?[0-9]+$/.test(value)) return t('form.wholeNumber', { label });
		if (field.type === 'number' && !/^-?[0-9]+(\.[0-9]+)?$/.test(value)) return t('form.number', { label });
		if (field.type === 'email' && !looksLikeEmail(value)) return t('form.emailField', { label });
		if (field.type === 'phone' && !/^\+?[0-9 ()-]{5,}$/.test(value)) return t('form.phoneField', { label });
		return undefined;
	}
	protected setOwn(label: string, value: string): void {
		this.ownValues.update((values) => ({ ...values, [label]: value }));
	}

	// TBP-1085: every field's own message under it, never the browser's bubble; the button is never greyed out waiting for one.
	private readonly checks = new FieldChecks();
	/** What blocks a new password before it is sent: missing, or the first rule it still breaks (TBP-1045). */
	private passwordBlock(): string | undefined {
		const t = this.t();
		const password = this.password();
		if (!password) return t('form.newPasswordMissing');
		const hint = passwordHintOf(this.options()?.password, password, this.email().trim() || null);
		return hint !== null && hint.kind === 'fix' ? t(hint.key, hint.vars) : undefined;
	}
	/** What the strength meter should not let a password lean on: the person's own email and names. */
	protected readonly userInputs = computed(() => [this.email(), this.firstName(), this.lastName()].filter((each) => each.trim() !== ''));
	/** The app's minimum password length, for the new-password hint (TBP-1042). */
	protected readonly minLength = computed(() => this.options()?.password?.minLength ?? 8);

	/** Bridge's answer about the password (its rules, a leaked password): under the password field, not at the top. */
	private passwordAnswer(error: unknown): boolean {
		if (!(isBridgeError(error, 'password-leaked') || (isBridgeError(error) && error.code === 'password_rules'))) return false;
		this.checks.add('password', errorMessage(error, this.t(), 'signup.error.create'), this.password());
		return true;
	}

	/** An app that offers sign-in links only takes no password: the person signs in by link. */
	protected readonly passwordTaken = computed(() => {
		const options = this.options();
		return options === null || options.methods.includes('password');
	});
	/** An app set to codes: the address first, its code, then the password (when the app takes one). Never with an invite. */
	protected readonly codeApp = computed(() => {
		const options = this.options();
		return !this.invite() && options !== null && emailConfirmationOf(options) === 'code';
	});
	/** Whether the first form asks for the password: not on a code app, where it comes after the code. */
	protected readonly passwordOffered = computed(() => this.passwordTaken() && !this.codeApp());
	/** The sign-up's code, waiting to be typed; then the password it asks for; then the steps that follow. */
	protected readonly codeStep = signal<SignUpCodeStep | null>(null);
	protected readonly choosingPassword = signal(false);
	/** The code was right, and the app and this browser can make passkeys: one first, or a password instead (TBP-862). */
	protected readonly offeringPasskey = signal(false);
	/** Whether to ask for a passkey first: the app offers passkeys and this browser can make them. */
	private async passkeyFirst(): Promise<boolean> {
		const options = this.options();
		return options !== null && options.methods.includes('passkeys') && (await getBridge().passkeys.supported());
	}
	protected readonly after = signal<SecondStep | null>(null);
	protected readonly choice = signal<{ workspaces: readonly WorkspaceChoice[]; choose: (id: string) => Promise<SignInStep> } | null>(null);
	protected readonly heldBack = signal<string | null>(null);
	protected readonly settled = signal(false);

	private goAfterSignIn(): void {
		const onSignIn = this.onSignIn();
		if (onSignIn) onSignIn();
		else void this.router.navigateByUrl(this.config?.afterSignIn ?? '/');
	}

	/** Where a finished code sign-up goes: as a sign-in does (the request's return, a workspace, a second step, the app). */
	protected readonly follow = (step: SignInStep): void => {
		const held = heldReturn(step);
		if (held !== null) {
			this.heldBack.set(held);
			return;
		}
		if (handOff(step)) {
			this.settled.set(true);
			return;
		}
		if (step.done) {
			this.settled.set(true);
			this.goAfterSignIn();
			return;
		}
		this.codeStep.set(null);
		this.choosingPassword.set(false);
		this.offeringPasskey.set(false);
		if (step.next === 'workspace') this.choice.set({ workspaces: step.workspaces, choose: step.choose });
		else if (step.next === 'second_step' || step.next === 'second_step_setup') this.after.set(step);
	};

	protected readonly chooseWorkspace = async (id: string): Promise<void> => {
		const choice = this.choice();
		if (choice) this.follow(await choice.choose(id));
	};

	protected readonly verifyCode = async (code: string): Promise<void> => {
		const codeStep = this.codeStep();
		if (codeStep === null) return;
		try {
			this.follow(await codeStep.verify(code, undefined, { passkeyFirst: await this.passkeyFirst() }));
		} catch (error) {
			// The code was right: the address is proved, and a passkey comes next, or the password.
			if (isBridgeError(error) && error.code === 'passkey_offered') {
				this.offeringPasskey.set(true);
				return;
			}
			if (isBridgeError(error) && error.code === 'password_required') {
				this.choosingPassword.set(true);
				return;
			}
			throw error;
		}
	};

	protected readonly resendCode = async (): Promise<number> => {
		const codeStep = this.codeStep();
		if (codeStep === null) return 60;
		const next = await codeStep.resend();
		this.codeStep.set(next);
		return next.resendIn;
	};

	protected readonly backFromCode = (): void => this.codeStep.set(null);

	/** Makes the new account's passkey on this device: signed up with it, no password. A closed dialog makes nothing. */
	protected async createPasskey(): Promise<void> {
		const codeStep = this.codeStep();
		if (this.loading() || codeStep === null) return;
		const t = this.t();
		this.failure.set(null);
		this.loading.set(true);
		try {
			this.follow(await codeStep.createPasskey());
		} catch (error) {
			this.failure.set(isBridgeError(error, 'cancelled') || isBridgeError(error, 'not-supported') ? t('signup.passkeyFailed') : errorMessage(error, t, 'signup.passkeyFailed'));
			this.onError()?.(error);
		} finally {
			this.loading.set(false);
		}
	}

	/** On an app without passwords: signed up with neither; the person signs in by email next time. */
	protected async withoutPasskey(): Promise<void> {
		const codeStep = this.codeStep();
		if (this.loading() || codeStep === null) return;
		const t = this.t();
		this.failure.set(null);
		this.loading.set(true);
		try {
			this.follow(await codeStep.finishWithoutPasskey());
		} catch (error) {
			// A field Bridge refused: the username taken, or a value not of its field's type, said as Bridge says it.
			this.failure.set(isBridgeError(error) && error.code === 'username_taken' ? t('signup.error.usernameTaken') : isBridgeError(error) && error.code === 'invalid_field' ? error.message : errorMessage(error, t, 'signup.error.create'));
			this.onError()?.(error);
		} finally {
			this.loading.set(false);
		}
	}

	protected async choosePassword(event: Event): Promise<void> {
		event.preventDefault();
		if (this.loading()) return;
		const form = event.currentTarget as HTMLFormElement;
		this.password.set(fieldValue(form, 'password') ?? this.password());
		if (!this.checks.check(form, { password: this.passwordBlock() }, { password: this.password() })) return;
		await this.sendChosenPassword(false);
	}

	/** The password chosen after the code; one from a public leak is caught here too, and on Warn may be used anyway (TBP-85). */
	protected async sendChosenPassword(acceptLeaked: boolean): Promise<void> {
		const codeStep = this.codeStep();
		if (this.loading() || codeStep === null) return;
		this.failure.set(null);
		this.loading.set(true);
		const password = this.password();
		try {
			this.follow(await codeStep.choosePassword(password, acceptLeaked ? { acceptLeaked: true } : {}));
		} catch (error) {
			this.leakedFor.set(isBridgeError(error, 'password-leaked') && error.leakedPasswords === 'warn' && !acceptLeaked ? password : null);
			if (!this.passwordAnswer(error)) this.failure.set(errorMessage(error, this.t(), 'signup.error.create'));
			this.onError()?.(error);
		} finally {
			this.loading.set(false);
		}
	}
	// An invite is its own way in, whether or not the app takes sign-ups.
	protected readonly closed = computed(() => {
		const options = this.options();
		return !this.invite() && options !== null && !options.signUp;
	});
	/** The email link finished the sign-up in another tab of this browser (link-relay). */
	protected readonly confirmed = signal(false);
	private stopRelay: (() => void) | null = null;
	private stopSession: (() => void) | null = null;

	/** Once the link finished the sign-up in another tab: on, signed in, when the session reached this tab too. */
	private afterConfirmed(): void {
		this.confirmed.set(true);
		this.stopSession?.();
		// The session reaches this tab on its own, in memory mode too (the tabs hand each other the access token): when it does, go on signed in.
		let left = false;
		this.stopSession = session.subscribe((state) => {
			if (left || state.status !== 'signed-in') return;
			left = true;
			this.goAfterSignIn();
		});
	}

	/** The app's sign-in options, once asked: they decide which fields the form asks (a code app asks no password at first). */
	private optionsArrived: Promise<unknown> = Promise.resolve();

	constructor() {
		inject(DestroyRef).onDestroy(() => {
			this.stopRelay?.();
			this.stopSession?.();
		});
		afterNextRender(() => {
			this.openedAt = Date.now();
			// A preview (TBP-1083): the given options and fields, and nothing asked.
			const preview = this.preview();
			if (preview !== undefined) {
				this.options.set(preview);
				const previewFields = this.previewFields();
				if (previewFields !== undefined) this.fields.set(previewFields);
				return;
			}
			const bridge = getBridge();
			const invite = this.invite();
			if (!invite) {
				bridge.signUp
					.fields()
					.then((found) => this.fields.set(found))
					.catch(() => undefined);
			}
			this.optionsArrived = bridge.signIn
				.options()
				.then(async (found) => {
					// Bridge's own page, opened for an app whose users sign in in the app, with no sign-in request and no invite:
					// on to the app's own sign-in page.
					if (this.config?.signInRequests && !invite) {
						const away = hostedPageRedirect(found, location.href, (await bridge.request.current()) !== null);
						if (away !== null) {
							location.replace(away);
							return;
						}
					}
					this.options.set(found);
				})
				.catch(() => undefined)
				.finally(() => this.optionsPending.set(false));
		});
	}

	/** Svelte's `tick()`: the page drawn anew (the fields the options ask are in the form). */
	private drawn(): Promise<void> {
		return new Promise((resolve) => {
			afterNextRender(() => resolve(), { injector: this.injector });
			this.changes.markForCheck();
		});
	}

	protected async submit(event: Event): Promise<void> {
		event.preventDefault();
		if (this.loading()) return;
		const form = event.currentTarget as HTMLFormElement;
		// Pressed before the app's options arrived: wait for them, so the form checks the fields it really asks.
		if (this.options() === null) {
			await this.optionsArrived.catch(() => undefined);
			await this.drawn();
		}
		if (!this.checkForm(form)) return;
		await this.send(false);
	}

	/**
	 * Reads what the fields hold (a browser that filled saved details in may not have told the page yet, TBP-1103) and checks
	 * each one (TBP-1085). Answers whether the form may be sent; if not, each field says what blocks it and the cursor is on the first.
	 */
	private checkForm(form: HTMLFormElement): boolean {
		const t = this.t();
		const invite = this.invite();
		const asked = this.asked();
		const read = (name: string, value: string): string => fieldValue(form, name) ?? value;
		if (!invite) this.email.set(read('email', this.email()));
		if (this.passwordOffered()) this.password.set(read('password', this.password()));
		if (this.askFirst()) this.firstName.set(read('firstName', this.firstName()));
		if (this.askLast()) this.lastName.set(read('lastName', this.lastName()));
		const email = this.email();
		const firstName = this.firstName();
		const lastName = this.lastName();
		const found: Record<string, string | undefined> = {};
		const values: Record<string, string> = {};
		if (this.askFirst() && !invite) {
			found['firstName'] = asked.firstName === 'required' && !firstName.trim() ? t('form.firstNameMissing') : undefined;
			values['firstName'] = firstName;
		}
		if (this.askLast() && !invite) {
			found['lastName'] = asked.lastName === 'required' && !lastName.trim() ? t('form.lastNameMissing') : undefined;
			values['lastName'] = lastName;
		}
		if (!invite && asked.username !== 'off') {
			const name = this.username().trim();
			found['username'] = name === '' ? (asked.username === 'required' ? t('form.usernameMissing') : undefined) : /^[A-Za-z0-9_-]{2,40}$/.test(name) ? undefined : t('form.usernameInvalid');
			values['username'] = this.username();
		}
		if (!invite) {
			found['email'] = !email.trim() ? t('form.emailMissing') : looksLikeEmail(email) ? undefined : t('profile.email.invalid');
			values['email'] = email;
		}
		if (this.passwordOffered()) {
			found['password'] = this.passwordBlock();
			values['password'] = this.password();
		}
		if (!invite && asked.phoneNumber === 'required') {
			found['phoneNumber'] = this.phoneNumber().trim() ? undefined : t('form.phoneMissing');
			values['phoneNumber'] = this.phoneNumber();
		}
		if (!invite) {
			for (const field of this.fields()?.own ?? []) {
				found[`own-${field.label}`] = this.ownProblem(field);
				values[`own-${field.label}`] = this.ownValues()[field.label] ?? '';
			}
		}
		return this.checks.check(form, found, values);
	}
	protected problemOf(name: string, value: string | undefined): string | null {
		return this.checks.of(name, value ?? '');
	}

	/** The workspace the sign-up asks for: named, unnamed, or none. */
	private workspaceOf(): { workspace?: string | true } {
		const workspace = this.workspace();
		return workspace === 'ask' ? { workspace: this.workspaceName().trim() || true } : workspace ? { workspace: true } : {};
	}

	/** What a provider's sign-up carries: the plan, the attribution and the workspace, as the form's own sign-up does. */
	protected readonly socialSignUp = () => ({ ...this.planOf(), ...this.attributionOf(), ...this.workspaceOf() });

	protected readonly socialFailed = (message: string, error: unknown): void => {
		this.failure.set(message);
		this.onError()?.(error);
	};

	protected async send(acceptLeaked: boolean): Promise<void> {
		if (this.loading()) return;
		this.failure.set(null);
		this.loading.set(true);
		const invite = this.invite();
		const asked = this.asked();
		const botCheck = this.botCheck();
		const password = this.password();
		const firstName = this.firstName();
		const lastName = this.lastName();
		const secret = this.passwordOffered() ? { password } : {};
		const address = this.email().trim();
		const names = {
			...(firstName.trim() ? { firstName: firstName.trim() } : {}),
			...(lastName.trim() ? { lastName: lastName.trim() } : {}),
		};
		try {
			const leak = acceptLeaked ? { acceptLeaked: true } : {};
			if (invite) {
				// Signed in at once, in the inviting workspace: the invite's link proved the address.
				await getBridge().invites.signUp({ token: invite, ...secret, ...names, ...leak });
				this.goAfterSignIn();
				return;
			}
			// On Block, the bot check's answer (it waits a moment for one); without one Bridge refuses, and the form says so.
			const turnstileToken = botCheck === undefined ? '' : await this.bot.take();
			const ownValues = this.ownValues();
			const own = (this.fields()?.own ?? []).flatMap((field) => {
				const value = field.type === 'boolean' ? (ownValues[field.label] === 'true' ? 'true' : ownValues[field.label] === undefined ? '' : 'false') : (ownValues[field.label] ?? '').trim();
				return value === '' ? [] : [{ label: field.label, value }];
			});
			const openedAt = this.openedAt;
			const username = this.username();
			const phoneNumber = this.phoneNumber();
			const started = await getBridge().signUp.start({
				email: address,
				...secret,
				...names,
				...leak,
				...(turnstileToken === '' ? {} : { turnstileToken }),
				formMs: Date.now() - openedAt,
				website: this.website(),
				...(asked.username !== 'off' && username.trim() ? { username: username.trim() } : {}),
				...(asked.phoneNumber !== 'off' && phoneNumber.trim() ? { phoneNumber: phoneNumber.trim() } : {}),
				...(own.length === 0 ? {} : { customParams: own }),
				...this.workspaceOf(),
				...this.attributionOf(),
				...this.planOf(),
				...this.connectRequestOf(),
			});
			this.onSent()?.(address);
			// An app set to codes: the code is typed here.
			if ('verify' in started) {
				this.codeStep.set(started);
				return;
			}
			this.sentTo.set(address);
			// The email link opens in a new tab, which finishes the sign-up there and tells this one.
			const config = this.config;
			if (config !== null && config !== undefined && this.stopRelay === null) this.stopRelay = onSignUpFinished(config.issuer, () => this.afterConfirmed());
		} catch (error) {
			this.leakedFor.set(isBridgeError(error, 'password-leaked') && error.leakedPasswords === 'warn' && !acceptLeaked ? password : null);
			if (!this.passwordAnswer(error)) this.failure.set(errorMessage(error, this.t(), 'signup.error.create'));
			this.onError()?.(error);
		} finally {
			this.loading.set(false);
			// Each answer of the bot check works once.
			if (botCheck !== undefined) this.botRound.update((round) => round + 1);
		}
	}
}
