import { afterNextRender, ChangeDetectionStrategy, Component, computed, input, signal, type TemplateRef } from '@angular/core';
import { errorMessage, FieldChecks, fieldValue, getBridge, handoffSignIn, looksLikeEmail, peekConfig, readHandoff, returnToProgram, useTranslator, type BridgeMessages, type HandoffState } from '@nebulr-group/bridge-angular/internal/core';
import { Alert } from '@nebulr-group/bridge-angular/internal/alert';
import { AuthFormWrapper } from '@nebulr-group/bridge-angular/internal/auth-form-wrapper';
import { FieldError } from '@nebulr-group/bridge-angular/internal/field-error';
import { PasswordInput } from '@nebulr-group/bridge-angular/internal/password-input';
import { Spinner } from '@nebulr-group/bridge-angular/internal/spinner';
import { WorkspaceChooser } from '@nebulr-group/bridge-angular/internal/workspace-chooser';

/**
 * Hand-off mode: signs the person in for a program on their own machine, such as a command-line tool, and sends the code
 * back to the program's loopback address. The program trades the code with its own verifier; no token ever reaches this
 * page, and this page's own session is not touched.
 *
 * It renders only when the bootstrap has `handoff: { loopback: true }`, and it refuses any request whose return address is
 * not `http://127.0.0.1:<port>` or `http://[::1]:<port>`.
 */
@Component({
	selector: 'bridge-handoff-sign-in',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [Alert, AuthFormWrapper, FieldError, PasswordInput, Spinner, WorkspaceChooser],
	template: `
		@if (handoff === null) {
			<bridge-auth-form-wrapper [heading]="null" [class]="klass()" [attr.style]="styleText()" data-bridge-handoff="not-offered">
				<bridge-alert variant="info">{{ t()('handoff.notOffered') }}</bridge-alert>
			</bridge-auth-form-wrapper>
		} @else if (view() === null) {
			<bridge-auth-form-wrapper [heading]="null" [class]="klass()" [attr.style]="styleText()" data-bridge-handoff="loading">
				<div class="bridge-auth-settling" data-bridge-auth-settling><bridge-spinner [size]="24" /></div>
			</bridge-auth-form-wrapper>
		} @else if (view()!.status === 'invalid') {
			<bridge-auth-form-wrapper [heading]="t()('handoff.heading', { program: name() })" [headingSnippet]="headingSnippet()" [class]="klass()" [attr.style]="styleText()" data-bridge-handoff="invalid">
				<bridge-alert variant="error">{{ t()('handoff.invalid', { program: name() }) }}</bridge-alert>
			</bridge-auth-form-wrapper>
		} @else if (view()!.status === 'done') {
			<bridge-auth-form-wrapper [heading]="t()('handoff.heading', { program: name() })" [headingSnippet]="headingSnippet()" [class]="klass()" [attr.style]="styleText()" data-bridge-handoff="done">
				<bridge-alert variant="success">{{ t()('handoff.done', { program: name() }) }}</bridge-alert>
			</bridge-auth-form-wrapper>
		} @else if (workspaces(); as workspaces) {
			<bridge-auth-form-wrapper [heading]="t()('workspace.chooseHeading')" [class]="klass()" [attr.style]="styleText()" data-bridge-handoff="workspace">
				@if (failure()) {<bridge-alert variant="error">{{ failure() }}</bridge-alert>}
				<bridge-workspace-chooser [workspaces]="workspaces" [onChoose]="choose" [messages]="messages()" />
			</bridge-auth-form-wrapper>
		} @else {
			<bridge-auth-form-wrapper [heading]="t()('handoff.heading', { program: name() })" [headingSnippet]="headingSnippet()" [class]="klass()" [attr.style]="styleText()" data-bridge-handoff="form">
				@if (failure()) {<bridge-alert variant="error">{{ failure() }}</bridge-alert>}
				<form novalidate (submit)="submit($event)">
					<div class="bridge-form-group">
						<label for="handoff-email">{{ t()('field.email') }}</label>
						<input id="handoff-email" name="email" type="email" autocomplete="username" [placeholder]="t()('placeholder.email')" required [value]="email()" (input)="email.set($any($event.target).value)" [disabled]="loading()" [attr.aria-invalid]="emailProblem() ? 'true' : null" [attr.aria-describedby]="emailProblem() ? 'handoff-email-problem' : null" />
						<bridge-field-error id="handoff-email-problem" field="email" [message]="emailProblem()" />
					</div>
					<div class="bridge-form-group">
						<label for="handoff-password">{{ t()('field.password') }}</label>
						<bridge-password-input
							id="handoff-password"
							name="password"
							autocomplete="current-password"
							[placeholder]="t()('placeholder.password')"
							required
							[(value)]="password"
							[disabled]="loading()"
							[showLabel]="t()('action.showPassword')"
							[hideLabel]="t()('action.hidePassword')"
							[aria-invalid]="passwordProblem() ? 'true' : undefined"
							[aria-describedby]="passwordProblem() ? 'handoff-password-problem' : undefined"
						/>
						<bridge-field-error id="handoff-password-problem" field="password" [message]="passwordProblem()" />
					</div>
					<button type="submit" class="bridge-btn bridge-btn-primary" [disabled]="loading()">
						@if (loading()) {<bridge-spinner [size]="16" /> {{ t()('login.submitting') }}} @else {{{ t()('login.submit') }}}
					</button>
				</form>
			</bridge-auth-form-wrapper>
		}
	`,
})
export class HandoffSignIn {
	/** The program's name, for the copy. Default: the bootstrap's `handoff.program`. */
	readonly program = input<string | undefined>(undefined);
	readonly headingSnippet = input<TemplateRef<unknown> | null | undefined>();
	/** Called with the address the browser is about to go to. */
	readonly onDone = input<((returnUrl: string) => void) | undefined>(undefined);
	readonly messages = input<BridgeMessages | undefined>(undefined);
	/** Classes for the form's element (bridge-svelte's `class`). */
	readonly klass = input<string | undefined>(undefined, { alias: 'class' });
	/** Inline style for the form's element (bridge-svelte's `style`). */
	readonly styleText = input<string | undefined>(undefined, { alias: 'style' });

	protected readonly t = useTranslator(() => this.messages());
	protected readonly handoff = peekConfig()?.handoff ?? null;
	protected readonly name = computed(() => this.program() ?? this.handoff?.program ?? '');

	protected readonly view = signal<HandoffState | null>(null);
	protected readonly email = signal('');
	protected readonly password = signal('');
	protected readonly loading = signal(false);
	protected readonly failure = signal<string | null>(null);
	protected readonly workspaces = computed(() => {
		const view = this.view();
		return view?.status === 'workspace' ? view.workspaces : null;
	});

	constructor() {
		afterNextRender(() => {
			this.view.set(readHandoff(new URL(location.href).searchParams));
		});
	}

	private settle(next: HandoffState): void {
		this.view.set(next);
		if (next.status === 'done') {
			this.onDone()?.(next.returnUrl);
			returnToProgram(next);
		}
	}

	private readonly checks = new FieldChecks();
	protected readonly emailProblem = computed(() => this.checks.of('email', this.email()));
	protected readonly passwordProblem = computed(() => this.checks.of('password', this.password()));

	protected async submit(event: Event): Promise<void> {
		event.preventDefault();
		const view = this.view();
		if (this.loading() || view?.status !== 'ready') return;
		const t = this.t();
		// Our own checks, under the fields (TBP-1085): what they hold now, also when the browser filled them in (TBP-1103).
		const form = event.currentTarget as HTMLFormElement;
		this.email.set(fieldValue(form, 'email') ?? this.email());
		this.password.set(fieldValue(form, 'password') ?? this.password());
		const email = this.email();
		const password = this.password();
		const found = {
			email: !email.trim() ? t('form.emailMissing') : !looksLikeEmail(email) ? t('profile.email.invalid') : undefined,
			password: password ? undefined : t('form.passwordMissing'),
		};
		if (!this.checks.check(form, found, { email, password })) return;
		this.failure.set(null);
		this.loading.set(true);
		try {
			this.settle(await handoffSignIn(getBridge(), view.request, { email: email.trim(), password }));
		} catch (error) {
			this.failure.set(errorMessage(error, t, 'login.error.invalidCredentials'));
		} finally {
			this.loading.set(false);
		}
	}

	protected readonly choose = async (id: string): Promise<void> => {
		const view = this.view();
		if (view?.status !== 'workspace') return;
		try {
			this.settle(await view.choose(id));
		} catch (error) {
			this.failure.set(errorMessage(error, this.t(), 'workspace.error.select'));
		}
	};
}
