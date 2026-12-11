import { afterNextRender, ChangeDetectionStrategy, Component, computed, input, signal, type OnInit, type TemplateRef } from '@angular/core';
import { emailConfirmationOf, type EmailCodeStep, type PasswordResetToken, type SignInOptions } from '@nebulr-group/bridge-auth-core';
import { errorMessage, FieldChecks, fieldValue, getBridge, looksLikeEmail, peekConfig, takeCarriedEmail, useTranslator, type BridgeMessages } from '@nebulr-group/bridge-angular/internal/core';
import { Alert } from '@nebulr-group/bridge-angular/internal/alert';
import { AuthFormWrapper } from '@nebulr-group/bridge-angular/internal/auth-form-wrapper';
import { EmailCodeScreen } from '@nebulr-group/bridge-angular/internal/email-code-screen';
import { FieldError } from '@nebulr-group/bridge-angular/internal/field-error';
import { SetPassword } from '@nebulr-group/bridge-angular/internal/set-password';
import { Spinner } from '@nebulr-group/bridge-angular/internal/spinner';

/**
 * Asks for a reset link. Bridge answers the same whether or not the address has an account, so the page always says the
 * email is on its way. On an app set to codes it asks for a code instead: the code screen, then "Choose a new password"
 * with the app's checklist, then "Password changed" with a way to sign in. A code reset never signs anyone in.
 */
@Component({
	selector: 'bridge-forgot-password',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [Alert, AuthFormWrapper, EmailCodeScreen, FieldError, SetPassword, Spinner],
	templateUrl: './forgot-password.component.html',
})
export class ForgotPassword implements OnInit {
	readonly heading = input<string | null | undefined>(undefined);
	readonly headingSnippet = input<TemplateRef<unknown> | null | undefined>();
	readonly description = input<string | null | undefined>(undefined);
	readonly loginHref = input<string | undefined>(undefined);
	readonly onSent = input<((email: string) => void) | undefined>(undefined);
	/** On an app set to codes: called once the new password is set. */
	readonly onDone = input<(() => void) | undefined>(undefined);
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
	protected readonly authBase = peekConfig()?.authBase ?? '/auth';

	// The address typed on the sign-in screen, when the person came from there: shown, and still theirs to change.
	// (Set in ngOnInit, where `preview` is known: `preview === undefined ? takeCarriedEmail() : ''`.)
	protected readonly email = signal('');
	protected readonly loading = signal(false);
	protected readonly sent = signal(false);
	protected readonly failure = signal<string | null>(null);
	/** On an app set to codes: the code screen, then the token to choose a new password with. */
	protected readonly codes = signal(false);
	/** An app whose people sign in with a username: asked for it here too; the code still goes to the email. */
	protected readonly byUsername = signal(false);
	/** Until the app's options are read (or could not be): the form is not drawn with a guessed button ("Send reset link" on an app
	    set to codes) for a moment (TBP-1083). A preview has its options from the start. */
	protected readonly optionsPending = signal(true);
	protected readonly codeStep = signal<EmailCodeStep<PasswordResetToken> | null>(null);
	protected readonly resetToken = signal<string | null>(null);

	private readonly checks = new FieldChecks();
	protected readonly emailProblem = computed(() => this.checks.of('email', this.email()));

	ngOnInit(): void {
		const preview = this.preview();
		this.email.set(preview === undefined ? takeCarriedEmail() : '');
		this.optionsPending.set(preview === undefined);
		// A preview (TBP-1083): the given options, and nothing asked.
		if (preview !== undefined) {
			this.codes.set(emailConfirmationOf(preview) === 'code');
			this.byUsername.set(preview.signInWith === 'username');
		}
	}

	constructor() {
		afterNextRender(() => {
			const preview = this.preview();
			if (preview !== undefined) {
				return;
			}
			getBridge()
				.signIn.options()
				.then((found) => {
					this.codes.set(emailConfirmationOf(found) === 'code');
					this.byUsername.set(found.signInWith === 'username');
				})
				.catch(() => undefined)
				.finally(() => this.optionsPending.set(false));
		});
	}

	protected readonly verifyCode = async (code: string): Promise<void> => {
		const step = this.codeStep();
		if (step === null) return;
		this.resetToken.set((await step.verify(code)).token);
	};
	protected readonly resendCode = async (): Promise<number> => {
		const step = this.codeStep();
		if (step === null) return 60;
		const next = await step.resend();
		this.codeStep.set(next);
		return next.resendIn;
	};
	protected readonly back = () => this.codeStep.set(null);

	protected async submit(event: Event): Promise<void> {
		event.preventDefault();
		if (this.loading()) return;
		// Our own check, under the field (TBP-1085): what the field holds now, also when the browser filled it in (TBP-1103).
		const form = event.currentTarget as HTMLFormElement;
		this.email.set(fieldValue(form, 'email') ?? this.email());
		const email = this.email();
		const byUsername = this.byUsername();
		const t = this.t();
		const missing = !email.trim() ? t(byUsername ? 'form.usernameMissing' : 'form.emailMissing') : !byUsername && !looksLikeEmail(email) ? t('profile.email.invalid') : undefined;
		if (!this.checks.check(form, { email: missing }, { email })) return;
		this.failure.set(null);
		this.loading.set(true);
		try {
			const step = await getBridge().password.forgot(email.trim(), { username: byUsername });
			if (step !== undefined) this.codeStep.set(step);
			else this.sent.set(true);
			this.onSent()?.(email.trim());
		} catch (error) {
			this.failure.set(errorMessage(error, this.t(), 'forgot.error.send'));
		} finally {
			this.loading.set(false);
		}
	}

	protected valueOf(event: Event): string {
		return (event.target as HTMLInputElement).value;
	}
}
