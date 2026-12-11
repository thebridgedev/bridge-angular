import { ChangeDetectionStrategy, Component, input, signal } from '@angular/core';
import type { EmailCodeStep, PasswordResetToken } from '@nebulr-group/bridge-auth-core';
import { errorMessage, getBridge, useTranslator, type BridgeMessages } from '@nebulr-group/bridge-angular/internal/core';
import { Alert } from '@nebulr-group/bridge-angular/internal/alert';
import { AuthFormWrapper } from '@nebulr-group/bridge-angular/internal/auth-form-wrapper';
import { EmailCodeScreen } from '@nebulr-group/bridge-angular/internal/email-code-screen';
import { SetPassword } from '@nebulr-group/bridge-angular/internal/set-password';
import { Spinner } from '@nebulr-group/bridge-angular/internal/spinner';

/**
 * The password the person signed in with appeared in a public data leak.
 *
 * On Warn they are signed in already: they can change it now (Bridge emails a link to set a new one) or go on with "Not
 * now". On Refuse no session was made: the only way on is a new password, through the same link. On an app set to codes
 * (TBP-70) the email holds a code instead: it is typed here, then the new password is chosen here, as on Forgot
 * password. The password itself never leaves Bridge; only a short piece of its hash is checked against the leak list.
 */
@Component({
	selector: 'bridge-leaked-password-step',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [Alert, AuthFormWrapper, EmailCodeScreen, SetPassword, Spinner],
	template: `
		@if (resetToken() !== null) {
			<bridge-set-password [token]="resetToken()!" [heading]="t()('forgot.chooseHeading')" [doneHeading]="t()('forgot.changedHeading')" [doneDescription]="t()('forgot.changedSignIn')" [loginHref]="loginHref()" [class]="klass()" [style]="styleText()" [messages]="messages()" data-bridge-sign-in-step="leaked-password" [attr.data-leaked-mode]="mode()" data-bridge-leaked-choose />
		} @else if (codeStep(); as step) {
			<bridge-email-code-screen
				[email]="step.email"
				[resendIn]="step.resendIn"
				[verify]="verifyCode"
				[resend]="resendCode"
				[onBack]="back"
				[class]="klass()"
				[style]="styleText()"
				[messages]="messages()"
				data-bridge-sign-in-step="leaked-password"
				[attr.data-leaked-mode]="mode()"
				data-bridge-leaked-code
			/>
		} @else {
			<bridge-auth-form-wrapper [heading]="t()('login.leaked.heading')" [class]="klass()" [attr.style]="styleText()" data-bridge-sign-in-step="leaked-password" [attr.data-leaked-mode]="mode()">
				<bridge-alert [variant]="mode() === 'refuse' ? 'error' : 'info'">{{ t()(mode() === 'refuse' ? 'login.leaked.refuse' : 'login.leaked.warn') }}</bridge-alert>
				@if (failure()) {<bridge-alert variant="error">{{ failure() }}</bridge-alert>}
				@if (sent()) {
					<bridge-alert variant="success" data-bridge-leaked-sent>{{ t()('login.leaked.sent', { email: email() }) }}</bridge-alert>
				} @else {
					<button type="button" class="bridge-btn bridge-btn-primary" data-bridge-leaked-change (click)="sendLink()" [disabled]="sending()">
						@if (sending()) {<bridge-spinner [size]="16" />}
						{{ t()('login.leaked.change') }}
					</button>
				}
				@if (mode() === 'warn') {
					<div class="bridge-forgot-row">
						<button type="button" class="bridge-link" data-bridge-leaked-not-now (click)="onNotNow()?.()">{{ sent() ? t()('invite.continue') : t()('login.leaked.notNow') }}</button>
					</div>
				}
			</bridge-auth-form-wrapper>
		}
	`,
})
export class LeakedPasswordStep {
	/** The address the person signed in with: the link goes there. */
	readonly email = input.required<string>();
	/** `warn`: signed in, may skip. `refuse`: not signed in, must set a new password. */
	readonly mode = input.required<'warn' | 'refuse'>();
	/** On Warn: go on without changing it. */
	readonly onNotNow = input<(() => void) | undefined>(undefined);
	/** On an app set to codes: where "Sign in" goes once the new password is set. */
	readonly loginHref = input<string | undefined>(undefined);
	readonly messages = input<BridgeMessages | undefined>(undefined);
	/** Classes for the form (bridge-svelte's `class`). */
	readonly klass = input<string | undefined>(undefined, { alias: 'class' });
	/** Inline style for the form (bridge-svelte's `style`). */
	readonly styleText = input<string | undefined>(undefined, { alias: 'style' });

	protected readonly t = useTranslator(() => this.messages());
	protected readonly sending = signal(false);
	protected readonly sent = signal(false);
	protected readonly failure = signal<string | null>(null);
	/** On an app set to codes: the code screen, then the token to choose the new password with. */
	protected readonly codeStep = signal<EmailCodeStep<PasswordResetToken> | null>(null);
	protected readonly resetToken = signal<string | null>(null);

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

	protected async sendLink(): Promise<void> {
		if (this.sending()) return;
		this.sending.set(true);
		this.failure.set(null);
		try {
			const step = await getBridge().password.forgot(this.email());
			if (step !== undefined) this.codeStep.set(step);
			else this.sent.set(true);
		} catch (error) {
			this.failure.set(errorMessage(error, this.t(), 'forgot.error.send'));
		} finally {
			this.sending.set(false);
		}
	}
}
