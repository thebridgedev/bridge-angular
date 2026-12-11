import { afterNextRender, ChangeDetectionStrategy, Component, computed, input, signal, type TemplateRef } from '@angular/core';
import { isBridgeError, type PasswordRules } from '@nebulr-group/bridge-auth-core';
import { errorMessage, FieldChecks, fieldValue, getBridge, passwordHintOf, peekConfig, previewLink, takeEmailLink, useTranslator, type BridgeMessages } from '@nebulr-group/bridge-angular/internal/core';
import { Alert } from '@nebulr-group/bridge-angular/internal/alert';
import { AuthFormWrapper } from '@nebulr-group/bridge-angular/internal/auth-form-wrapper';
import { FieldError } from '@nebulr-group/bridge-angular/internal/field-error';
import { LinkGone } from '@nebulr-group/bridge-angular/internal/link-gone';
import { NoReferrer } from '@nebulr-group/bridge-angular/internal/no-referrer';
import { PasswordHint } from '@nebulr-group/bridge-angular/internal/password-hint';
import { PasswordInput } from '@nebulr-group/bridge-angular/internal/password-input';
import { PasswordStrength } from '@nebulr-group/bridge-angular/internal/password-strength';
import { Spinner } from '@nebulr-group/bridge-angular/internal/spinner';

/**
 * Sets a new password from a reset link. It signs nobody in and ends every session of the account, so the page goes on
 * to sign-in. A password from a public data leak is refused, or on Warn taken once the person confirms; a meter shows
 * how strong the new one is.
 */
@Component({
	selector: 'bridge-set-password',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [Alert, AuthFormWrapper, FieldError, LinkGone, NoReferrer, PasswordHint, PasswordInput, PasswordStrength, Spinner],
	templateUrl: './set-password.component.html',
})
export class SetPassword {
	/** The reset link's token. @default read from the page's address */
	readonly token = input<string | undefined>(undefined);
	readonly heading = input<string | null | undefined>(undefined);
	readonly headingSnippet = input<TemplateRef<unknown> | null | undefined>();
	readonly loginHref = input<string | undefined>(undefined);
	/** The heading and line once the password is set. @default "Password set" and "Your password is set. Sign in with your new password." */
	readonly doneHeading = input<string | undefined>(undefined);
	readonly doneDescription = input<string | undefined>(undefined);
	readonly onDone = input<(() => void) | undefined>(undefined);
	/**
	 * Whether the password strength meter shows under the new password (TBP-1086). Default true; the app's own setting
	 * (Bridge's `passwordStrength`, sent as `password.strengthMeter`) can hide it too. Leave it out with `false`, or place the
	 * PasswordStrength component yourself.
	 */
	readonly passwordStrength = input(true);
	readonly messages = input<BridgeMessages | undefined>(undefined);
	/** Classes for the form (bridge-svelte's `class`). */
	readonly klass = input<string | undefined>(undefined, { alias: 'class' });
	/** Inline style for the form (bridge-svelte's `style`). */
	readonly styleText = input<string | undefined>(undefined, { alias: 'style' });

	protected readonly t = useTranslator(() => this.messages());
	protected readonly authBase = peekConfig()?.authBase ?? '/auth';

	protected readonly linkToken = signal<string | null>(null);
	protected readonly checked = signal(false);
	protected readonly password = signal('');
	protected readonly confirm = signal('');
	protected readonly rules = signal<PasswordRules | null>(null);
	/** The app's minimum password length, for the new-password hint (TBP-1042). */
	protected readonly minLength = computed(() => this.rules()?.minLength ?? 8);
	protected readonly loading = signal(false);
	protected readonly done = signal(false);
	/** What the reset handed back to add one passkey on this browser (TBP-536), and how that went. */
	protected readonly afterReset = signal<{ readonly pass: string; readonly verifier: string } | null>(null);
	protected readonly passkey = signal<'offer' | 'working' | 'made' | 'failed' | null>(null);
	protected readonly failure = signal<string | null>(null);
	/** The password Bridge said is in a public leak, on Warn: the person may use it anyway. */
	protected readonly leakedFor = signal<string | null>(null);
	/** The link was used already or has expired: told on opening, before a new password is typed for nothing. */
	protected readonly gone = signal<'used' | 'expired' | null>(null);

	// TBP-1085: each field's own message under it, never the browser's bubble; the button is never greyed out waiting for one.
	private readonly checks = new FieldChecks();
	protected readonly passwordProblem = computed(() => this.checks.of('password', this.password()));
	protected readonly confirmProblem = computed(() => this.checks.of('confirm', this.confirm()));

	constructor() {
		afterNextRender(() => {
			const linkToken = this.token() ?? takeEmailLink('reset-password');
			this.linkToken.set(linkToken);
			this.checked.set(true);
			// The page's one button is the only thing that uses the link: looking at it first spends nothing.
			if (linkToken !== null) void previewLink(linkToken).then((state) => this.gone.set(state === 'open' ? null : state));
			getBridge()
				.signIn.options()
				.then((found) => this.rules.set(found.password ?? null))
				.catch(() => undefined);
		});
	}

	/** One passkey on this browser, with what the reset handed back; signs nobody in. Never stops the way to sign-in. */
	protected async addPasskey(): Promise<void> {
		const afterReset = this.afterReset();
		if (afterReset === null) return;
		this.passkey.set('working');
		try {
			await getBridge().passkeys.addAfterReset(afterReset);
			this.passkey.set('made');
		} catch {
			this.passkey.set('failed');
		}
		this.afterReset.set(null);
	}

	protected async submit(event: Event): Promise<void> {
		event.preventDefault();
		if (this.loading() || !this.checked()) return;
		const form = event.currentTarget as HTMLFormElement;
		this.password.set(fieldValue(form, 'password') ?? this.password());
		this.confirm.set(fieldValue(form, 'confirm') ?? this.confirm());
		const password = this.password();
		const confirm = this.confirm();
		const t = this.t();
		const hint = passwordHintOf(this.rules(), password);
		const found = {
			password: !password ? t('form.newPasswordMissing') : hint !== null && hint.kind === 'fix' ? t(hint.key, hint.vars) : undefined,
			confirm: !confirm ? t('form.confirmMissing') : password && confirm !== password ? t('forgot.error.mismatch') : undefined,
		};
		if (!this.checks.check(form, found, { password, confirm })) return;
		await this.send(false);
	}

	protected async send(acceptLeaked: boolean): Promise<void> {
		const linkToken = this.linkToken();
		if (this.loading() || linkToken === null) return;
		const password = this.password();
		this.failure.set(null);
		this.loading.set(true);
		try {
			const answered = await getBridge().password.set(linkToken, password, acceptLeaked ? { acceptLeaked: true } : {});
			this.afterReset.set(answered?.afterReset ?? null);
			this.passkey.set(this.afterReset() !== null && getBridge().passkeys.supported !== undefined && (await getBridge().passkeys.supported()) ? 'offer' : null);
			this.done.set(true);
			this.onDone()?.();
		} catch (error) {
			this.leakedFor.set(isBridgeError(error, 'password-leaked') && error.leakedPasswords === 'warn' && !acceptLeaked ? password : null);
			// Bridge's answer about the password (its rules, a leaked password): under the password field (TBP-1085).
			if (isBridgeError(error, 'password-leaked') || (isBridgeError(error) && error.code === 'password_rules')) this.checks.add('password', errorMessage(error, this.t(), 'forgot.error.update'), password);
			else this.failure.set(errorMessage(error, this.t(), 'forgot.error.update'));
		} finally {
			this.loading.set(false);
		}
	}
}
