import { afterNextRender, ChangeDetectionStrategy, Component, computed, inject, input, signal, type TemplateRef } from '@angular/core';
import { Router } from '@angular/router';
import { isBridgeError, type SignInOptions, type SignInStep, type WorkspaceChoice } from '@nebulr-group/bridge-auth-core';
import {
	announceSignUpFinished,
	bounded,
	errorMessage,
	FieldChecks,
	fieldValue,
	getBridge,
	handOff,
	heldReturn,
	leave,
	passwordHintOf,
	peekConfig,
	previewLink,
	takeEmailLink,
	useTranslator,
	type BridgeMessages,
} from '@nebulr-group/bridge-angular/internal/core';
import { Alert } from '@nebulr-group/bridge-angular/internal/alert';
import { AuthFormWrapper } from '@nebulr-group/bridge-angular/internal/auth-form-wrapper';
import { LinkConfirm } from '@nebulr-group/bridge-angular/internal/link-confirm';
import { LinkGone } from '@nebulr-group/bridge-angular/internal/link-gone';
import { PasswordHint } from '@nebulr-group/bridge-angular/internal/password-hint';
import { PasswordInput } from '@nebulr-group/bridge-angular/internal/password-input';
import { PasswordStrength } from '@nebulr-group/bridge-angular/internal/password-strength';
import { ReturnContinue } from '@nebulr-group/bridge-angular/internal/return-continue';
import { SecondStepForm } from '@nebulr-group/bridge-angular/internal/second-step-form';
import { Spinner } from '@nebulr-group/bridge-angular/internal/spinner';
import { WorkspaceChooser } from '@nebulr-group/bridge-angular/internal/workspace-chooser';

type SecondStep = Extract<SignInStep, { next: 'second_step' } | { next: 'second_step_setup' }>;
type State =
	| { step: 'checking' }
	| { step: 'confirm'; token: string }
	| { step: 'gone'; state: 'used' | 'expired' }
	| { step: 'working' }
	| { step: 'return'; url: string }
	| { step: 'signed-in'; to: string }
	| { step: 'workspace'; workspaces: readonly WorkspaceChoice[]; choose: (id: string) => Promise<SignInStep> }
	| { step: 'second'; second: SecondStep }
	| { step: 'failed'; message: string; kind: string | null }
	| { step: 'already'; then: () => void }
	| { step: 'password'; token: string; error: string | null; sending: boolean; leaked?: string };

/**
 * Finishes a sign-up from its email link, in the browser that started it, and signs the person in right here, in the tab
 * the link opened, whichever storage the app uses. The tab that started the sign-up is told it finished (link-relay), and
 * goes on signed in too, or says where the person is. Opened in another browser or on another device it says so, offers
 * to sign up again here, and the link still works in the right browser.
 *
 * Every wait has a bound: finishing fails with an error after a while, and once signed in the page goes on, or offers a
 * link when it cannot.
 *
 * Signing up again with an address that already has an account, at the app's limit of workspaces one person can create,
 * signs the person in: the page says "You already have an account, so we signed you in", then the usual workspace pick.
 */
@Component({
	selector: 'bridge-verify-email',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [Alert, AuthFormWrapper, LinkConfirm, LinkGone, PasswordHint, PasswordInput, PasswordStrength, ReturnContinue, SecondStepForm, Spinner, WorkspaceChooser],
	templateUrl: './verify-email.component.html',
})
export class VerifyEmail {
	/** The link's token. Default: read from the page's address. */
	readonly token = input<string | undefined>(undefined);
	readonly headingSnippet = input<TemplateRef<unknown> | null | undefined>();
	/** Called once signed in. Without it, the page goes to `auth.afterSignIn`. */
	readonly onSignIn = input<(() => void) | undefined>(undefined);
	readonly onError = input<((error: unknown) => void) | undefined>(undefined);
	/**
	 * Whether the password strength meter shows under the new password (TBP-1086). Default true; the app's own setting
	 * (Bridge's `passwordStrength`, sent as `password.strengthMeter`) can hide it too. Leave it out with `false`, or place the
	 * PasswordStrength component yourself.
	 */
	readonly passwordStrength = input(true);
	readonly messages = input<BridgeMessages | undefined>(undefined);
	/** Classes for the form's element (bridge-svelte's `class`). */
	readonly klass = input<string | undefined>(undefined, { alias: 'class' });
	/** Inline style for the form's element (bridge-svelte's `style`). */
	readonly styleText = input<string | undefined>(undefined, { alias: 'style' });

	protected readonly t = useTranslator(() => this.messages());
	private readonly config = peekConfig();
	protected readonly authBase = this.config?.authBase ?? '/auth';
	private readonly router = inject(Router);

	protected readonly view = signal<State>({ step: 'checking' });
	/** A repeat sign-up at the workspace limit signed the person in (no workspace was made). */
	protected readonly already = signal(false);
	protected readonly rules = signal<SignInOptions['password']>(undefined);
	// The app's minimum length, for the field's hint: the same number as the checklist under it.
	protected readonly minLength = computed(() => this.rules()?.minLength ?? 8);

	private async finish(): Promise<void> {
		const onSignIn = this.onSignIn();
		if (onSignIn) {
			onSignIn();
			return;
		}
		// Signing in runs the route guard again, and that newer navigation can cancel this one: go again, then offer a link.
		const to = this.config?.afterSignIn ?? '/';
		const here = location.pathname;
		if (!(await leave(() => this.router.navigateByUrl(to), () => location.pathname !== here))) this.view.set({ step: 'signed-in', to });
	}

	/** auth-core's finish, with the password chosen at the link (from the release that takes it). */
	private readonly finishSignUp = (link: string, password?: string, acceptLeaked = false): Promise<SignInStep> =>
		(getBridge().signUp.finish as (token: string, password?: string, options?: { acceptLeaked?: boolean }) => Promise<SignInStep>)(link, password, acceptLeaked ? { acceptLeaked: true } : {});

	/** A sign-up started with no password: the person chooses it here, and the link is finished with it. */
	protected readonly chosen = signal('');

	// TBP-1085, TBP-1045: the password's own message under it, never the browser's bubble or a greyed-out button.
	private readonly checks = new FieldChecks();
	protected readonly chosenProblem = computed(() => this.checks.of('password', this.chosen()));

	protected async choosePassword(event: Event): Promise<void> {
		event.preventDefault();
		const view = this.view();
		if (view.step !== 'password' || view.sending) return;
		const t = this.t();
		const form = event.currentTarget as HTMLFormElement;
		this.chosen.set(fieldValue(form, 'password') ?? this.chosen());
		const chosen = this.chosen();
		const hint = passwordHintOf(this.rules(), chosen);
		if (!this.checks.check(form, { password: !chosen ? t('form.newPasswordMissing') : hint !== null && hint.kind === 'fix' ? t(hint.key, hint.vars) : undefined }, { password: chosen })) return;
		await this.sendPassword(false);
	}

	protected async sendPassword(acceptLeaked: boolean): Promise<void> {
		const view = this.view();
		if (view.step !== 'password' || view.sending) return;
		const t = this.t();
		const link = view.token;
		const chosen = this.chosen();
		this.view.set({ ...view, sending: true, error: null });
		try {
			await this.follow(await bounded(this.finishSignUp(link, chosen, acceptLeaked)));
		} catch (error) {
			if (isBridgeError(error) && (error.code === 'password_rules' || error.code === 'password_required')) {
				this.view.set({ step: 'password', token: link, sending: false, error: errorMessage(error, t, 'password.tooShort') });
				return;
			}
			// A password from a public leak: choose another, or on Warn use it anyway.
			if (isBridgeError(error, 'password-leaked')) {
				this.view.set({ step: 'password', token: link, sending: false, error: errorMessage(error, t), ...(error.leakedPasswords === 'warn' && !acceptLeaked ? { leaked: chosen } : {}) });
				return;
			}
			this.fail(error);
		}
	}

	private fail(error: unknown): void {
		this.view.set({ step: 'failed', message: errorMessage(error, this.t(), 'link.error.invalid'), kind: isBridgeError(error) ? error.kind : null });
		this.onError()?.(error);
	}

	/** The sign-up is finished and signed in: the tab that started it stops waiting (link-relay). */
	private announce(): void {
		if (this.config?.issuer !== undefined) announceSignUpFinished(this.config.issuer);
	}

	private async follow(step: SignInStep): Promise<void> {
		if (step.done) this.announce();
		if (!step.done && step.next === 'workspace' && step.alreadyHadAccount === true) this.already.set(true);
		// Signed in instead of a new workspace: say so before going on.
		if (step.done && step.alreadyHadAccount === true && !this.already()) {
			this.already.set(true);
			this.view.set({ step: 'already', then: () => void this.follow(step) });
			return;
		}
		const held = heldReturn(step);
		if (held !== null) this.view.set({ step: 'return', url: held });
		else if (handOff(step)) this.view.set({ step: 'working' });
		else if (step.done) await this.finish();
		else if (step.next === 'workspace') this.view.set({ step: 'workspace', workspaces: step.workspaces, choose: step.choose });
		// A link never answers verify_email (only a social sign-up with an unconfirmed address does, on the sign-in form).
		else if (step.next !== 'verify_email') this.view.set({ step: 'second', second: step });
	}

	protected readonly onStep = (next: SignInStep): void => void this.follow(next);

	constructor() {
		afterNextRender(() => {
			getBridge()
				.signIn.options()
				.then((found) => this.rules.set(found.password))
				.catch(() => undefined);
			// The token given, or the page's own address.
			const found = this.token() ?? takeEmailLink('verify-email');
			if (found === null) {
				this.view.set({ step: 'failed', message: this.t()('verify.missingLink'), kind: null });
				return;
			}
			// One button first: nothing is used up until it is pressed, so a mail scanner spoils nothing.
			void previewLink(found).then((state) => {
				this.view.set(state === 'open' ? { step: 'confirm', token: found } : { step: 'gone', state });
			});
		});
	}

	protected readonly confirm = (): void => {
		const view = this.view();
		if (view.step !== 'confirm') return;
		const found = view.token;
		this.view.set({ step: 'working' });
		void this.start(found);
	};

	private async start(found: string): Promise<void> {
		try {
			// Finished here, in the tab the link opened, and signed in here (owner, 24 Nov): no hand-off to the first tab.
			await this.follow(await bounded(this.finishSignUp(found)));
		} catch (error) {
			// Started with no password: the person chooses it now; the link stays usable.
			if (isBridgeError(error) && error.code === 'password_required') {
				this.view.set({ step: 'password', token: found, error: null, sending: false });
				return;
			}
			this.fail(error);
		}
	}

	protected readonly choose = async (id: string): Promise<void> => {
		const view = this.view();
		if (view.step !== 'workspace') return;
		try {
			await this.follow(await view.choose(id));
		} catch (error) {
			this.fail(error);
		}
	};
}
