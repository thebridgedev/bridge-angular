import { afterNextRender, ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { isBridgeError, type PasswordRules } from '@nebulr-group/bridge-auth-core';
import { errorMessage, FieldChecks, fieldValue, getBridge, passwordHintOf, session, useTranslator, withRecheck, type BridgeMessages } from '@nebulr-group/bridge-angular/internal/core';
import { Alert } from '@nebulr-group/bridge-angular/internal/alert';
import { Spinner } from '@nebulr-group/bridge-angular/internal/spinner';
import { PasswordInput } from '@nebulr-group/bridge-angular/internal/password-input';
import { PasswordHint } from '@nebulr-group/bridge-angular/internal/password-hint';
import { FieldError } from '@nebulr-group/bridge-angular/internal/field-error';

/**
 * Changing the signed-in person's password: the current one, the new one against the app's checklist, and Bridge's
 * answer: a wrong current password, a password used recently ("You've used this password recently"), or done. The
 * person's other devices are signed out; this one stays signed in. The element is bridge-svelte's
 * `<div class="bridge-change-password">`: `class` and `style` put on it stay on it.
 */
@Component({
	selector: 'bridge-change-password',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [Alert, Spinner, PasswordInput, PasswordHint, FieldError],
	host: { class: 'bridge-change-password', 'data-bridge-change-password': '' },
	template: `
		@if (heading() !== null) {<h3>{{ heading() ?? t()('password.changeHeading') }}</h3>}
		@if (done()) {<bridge-alert variant="success" data-bridge-password-changed>{{ t()('password.changed') }}</bridge-alert>}
		@if (failure()) {<bridge-alert variant="error" data-bridge-password-change-error>{{ failure() }}</bridge-alert>}
		<form novalidate (submit)="submit($event)">
			<div class="bridge-form-group">
				<label for="change-password-current">{{ t()('field.currentPassword') }}</label>
				<bridge-password-input [id]="'change-password-current'" name="current" autocomplete="current-password" required [(value)]="current" [disabled]="loading()" [aria-invalid]="currentProblem() ? 'true' : undefined" [aria-describedby]="currentProblem() ? 'change-password-current-problem' : undefined" [showLabel]="t()('action.showPassword')" [hideLabel]="t()('action.hidePassword')" />
				<bridge-field-error id="change-password-current-problem" field="current" [message]="currentProblem()" [attr.data-bridge-password-change-error]="currentProblem() ? '' : null" />
			</div>
			<div class="bridge-form-group">
				<label for="change-password-new">{{ t()('field.newPassword') }}</label>
				<bridge-password-input [id]="'change-password-new'" name="password" autocomplete="new-password" required [(value)]="password" [disabled]="loading()" aria-describedby="change-password-rules" [aria-invalid]="passwordProblem() ? 'true' : undefined" [showLabel]="t()('action.showPassword')" [hideLabel]="t()('action.hidePassword')" />
				<bridge-password-hint id="change-password-rules" [rules]="rules()" [password]="password()" [email]="email()" [problem]="passwordProblem()" [t]="t()" [attr.data-bridge-password-change-error]="passwordProblem() ? '' : null" />
			</div>
			<button type="submit" class="bridge-btn bridge-btn-primary" [disabled]="loading()">
				@if (loading()) {<bridge-spinner [size]="16" />} {{ t()('password.changeSubmit') }}
			</button>
		</form>
	`,
})
export class ChangePassword {
	/** Heading above the form. @default "Change password"; `null` for none */
	readonly heading = input<string | null | undefined>(undefined);
	readonly onChange = input<(() => void) | undefined>(undefined);
	readonly onError = input<((error: unknown) => void) | undefined>(undefined);
	readonly messages = input<BridgeMessages | undefined>(undefined);

	protected readonly t = useTranslator(() => this.messages());

	protected readonly current = signal('');
	protected readonly password = signal('');
	protected readonly rules = signal<PasswordRules | null>(null);
	protected readonly loading = signal(false);
	protected readonly failure = signal<string | null>(null);
	protected readonly done = signal(false);
	protected readonly email = computed(() => {
		const s = session();
		return s.status === 'signed-in' ? s.user.email : null;
	});
	// TBP-1085: each field's own message under it, never the browser's bubble; the button is never greyed out waiting for one.
	private readonly checks = new FieldChecks();
	protected readonly currentProblem = computed(() => this.checks.of('current', this.current()));
	protected readonly passwordProblem = computed(() => this.checks.of('password', this.password()));

	constructor() {
		afterNextRender(() => {
			getBridge()
				.signIn.options()
				.then((found) => this.rules.set(found.password ?? null))
				.catch(() => undefined);
		});
	}

	/** A refused change, in the person's words. */
	private changeError(error: unknown): string {
		const t = this.t();
		if (isBridgeError(error) && error.code === 'wrong_password') return t('password.wrongCurrent');
		if (isBridgeError(error) && error.code === 'password_rules' && error.failed?.includes('history')) return t('password.history');
		return errorMessage(error, t, 'error.generic');
	}

	protected async submit(event: Event): Promise<void> {
		event.preventDefault();
		if (this.loading()) return;
		const t = this.t();
		const form = event.currentTarget as HTMLFormElement;
		this.current.set(fieldValue(form, 'current') ?? this.current());
		this.password.set(fieldValue(form, 'password') ?? this.password());
		const current = this.current();
		const password = this.password();
		const hint = passwordHintOf(this.rules(), password, this.email());
		const found = {
			current: current ? undefined : t('form.currentPasswordMissing'),
			password: !password ? t('form.newPasswordMissing') : hint !== null && hint.kind === 'fix' ? t(hint.key, hint.vars) : undefined,
		};
		if (!this.checks.check(form, found, { current, password })) return;
		this.failure.set(null);
		this.done.set(false);
		this.loading.set(true);
		try {
			await withRecheck(() => getBridge().password.change({ current, password }));
			this.current.set('');
			this.password.set('');
			this.done.set(true);
			this.onChange()?.();
		} catch (error) {
			// The current password, the app's rules or a leaked password: said under that field (TBP-1085); the rest at the top.
			if (isBridgeError(error, 'cancelled')) this.failure.set(null);
			else if (isBridgeError(error) && error.code === 'wrong_password') this.checks.add('current', this.changeError(error), current);
			else if (isBridgeError(error, 'password-leaked') || (isBridgeError(error) && error.code === 'password_rules')) this.checks.add('password', this.changeError(error), password);
			else this.failure.set(this.changeError(error));
			this.onError()?.(error);
		} finally {
			this.loading.set(false);
		}
	}
}
