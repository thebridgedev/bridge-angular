import { afterNextRender, ChangeDetectionStrategy, Component, computed, DestroyRef, ElementRef, inject, Injector, input, signal, viewChild } from '@angular/core';
import { codeErrorMessage, codeSpent, countdown, FieldChecks, useTranslator, type BridgeMessages } from '@nebulr-group/bridge-angular/internal/core';
import { Alert } from '@nebulr-group/bridge-angular/internal/alert';
import { AuthFormWrapper } from '@nebulr-group/bridge-angular/internal/auth-form-wrapper';
import { CodeInput } from '@nebulr-group/bridge-angular/internal/code-input';
import { FieldError } from '@nebulr-group/bridge-angular/internal/field-error';
import { Spinner } from '@nebulr-group/bridge-angular/internal/spinner';

/**
 * The code screen of an email code (sign-in, sign-up, forgot password): the address the code went to, partly hidden,
 * the six-digit field, "Send a new code" after its 60-second wait, and "Wrong email?" back to the form. A wrong code
 * says how many tries are left; an expired one asks for a new code. Bridge answers the same whether or not the address
 * has an account, so this screen never says which.
 */
@Component({
	selector: 'bridge-email-code-screen',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [Alert, AuthFormWrapper, CodeInput, FieldError, Spinner],
	template: `
		<bridge-auth-form-wrapper [heading]="heading() === undefined ? t()('code.heading') : heading()" [class]="klass()" [attr.style]="styleText()" data-bridge-code-screen>
			@if (reason()) {<p class="bridge-step-desc" data-bridge-code-reason>{{ reason() }}</p>}
			<p class="bridge-step-desc" data-bridge-code-sent-to>{{ t()('code.sentTo', { email: email() }) }}</p>
			@if (notice()) {<bridge-alert variant="info">{{ notice() }}</bridge-alert>}
			<form #form novalidate (submit)="submit($event)">
				<bridge-code-input [id]="'bridge-email-code'" [label]="t()('field.emailCode')" [name]="'code'" [(value)]="code" [disabled]="loading() || spent()" [invalid]="failure() !== null || codeProblem() !== null" [describedBy]="failure() ? 'bridge-code-error' : codeProblem() ? 'bridge-email-code-problem' : undefined" [error]="failure()" [onComplete]="complete" />
				<!-- TBP-1142: a refused code is said right under the boxes. -->
				<bridge-field-error id="bridge-code-error" field="code" [message]="failure()" [attr.data-bridge-code-error]="failure() ? '' : null" />
				@if (!failure()) {<bridge-field-error id="bridge-email-code-problem" field="code" [message]="codeProblem()" />}
				<button type="submit" class="bridge-btn bridge-btn-primary" [disabled]="loading() || spent()">
					@if (loading()) {<bridge-spinner [size]="16" />} {{ t()('code.verify') }}
				</button>
			</form>
			<div class="bridge-forgot-row">
				<button type="button" class="bridge-link" data-bridge-code-resend (click)="again()" [disabled]="loading() || left() > 0">
					{{ left() > 0 ? t()('code.resendIn', { time: countdown(left()) }) : t()('code.resend') }}
				</button>
			</div>
			<div class="bridge-form-footer">
				<button type="button" class="bridge-link" data-bridge-code-back (click)="onBack()()" [disabled]="loading()">{{ t()('code.wrongEmail') }}</button>
			</div>
		</bridge-auth-form-wrapper>
	`,
})
export class EmailCodeScreen {
	/** The address the code went to, partly hidden, as Bridge gives it. */
	readonly email = input.required<string>();
	/** Seconds until a new code may be asked for. @default 60 */
	readonly resendIn = input(60);
	readonly heading = input<string | null | undefined>(undefined);
	/** Why the code was sent, said above it: e.g. a provider that did not confirm the address (TBP-1064). @default none */
	readonly reason = input<string | null>(null);
	/** Goes on with the code; a refusal it throws is shown here. */
	readonly verify = input.required<(code: string) => Promise<void>>();
	/** Asks for a new code; answers the seconds until the next one may be asked for. */
	readonly resend = input.required<() => Promise<number>>();
	/** "Wrong email?": back to the form. */
	readonly onBack = input.required<() => void>();
	readonly messages = input<BridgeMessages | undefined>(undefined);
	/** Classes for the form (bridge-svelte's `class`). */
	readonly klass = input<string | undefined>(undefined, { alias: 'class' });
	/** Inline style for the form (bridge-svelte's `style`). */
	readonly styleText = input<string | undefined>(undefined, { alias: 'style' });

	protected readonly t = useTranslator(() => this.messages());
	protected readonly countdown = countdown;

	protected readonly code = signal('');
	protected readonly loading = signal(false);
	protected readonly failure = signal<string | null>(null);
	protected readonly spent = signal(false);
	protected readonly notice = signal<string | null>(null);
	private readonly waitUntil = signal(0);
	private readonly now = signal(Date.now());
	private timer: ReturnType<typeof setInterval> | null = null;
	protected readonly left = computed(() => Math.max(0, Math.ceil((this.waitUntil() - this.now()) / 1000)));
	private readonly form = viewChild<ElementRef<HTMLFormElement>>('form');
	private readonly injector = inject(Injector);

	private readonly checks = new FieldChecks();
	protected readonly codeProblem = computed(() => this.checks.of('code', this.code()));
	protected readonly complete = () => void this.submit();

	constructor() {
		afterNextRender(() => {
			this.waitUntil.set(Date.now() + this.resendIn() * 1000);
			this.timer = setInterval(() => this.now.set(Date.now()), 1000);
			this.focusCode();
		});
		inject(DestroyRef).onDestroy(() => {
			if (this.timer !== null) clearInterval(this.timer);
		});
	}

	/**
	 * Puts the cursor in the code field, once it can take it: when the screen opens (the button just pressed is gone), and
	 * after a refused code or a new code (the field, or the button pressed, was disabled meanwhile, which drops the focus).
	 */
	private focusCode(): void {
		afterNextRender(
			() => {
				const field = this.form()?.nativeElement.querySelector<HTMLInputElement>('input[autocomplete="one-time-code"]');
				if (field && !field.disabled) field.focus();
			},
			{ injector: this.injector },
		);
	}

	protected async submit(event?: Event): Promise<void> {
		event?.preventDefault();
		if (this.loading() || this.spent()) return;
		// Enter or the button with the code not all typed: said under the field (TBP-1085), never a greyed-out button.
		const form = event?.currentTarget instanceof HTMLFormElement ? event.currentTarget : null;
		const code = this.code();
		if (!this.checks.check(form, { code: code.length === 6 ? undefined : this.t()('form.codeMissing') }, { code })) return;
		this.failure.set(null);
		this.notice.set(null);
		this.loading.set(true);
		try {
			await this.verify()(code);
		} catch (error) {
			this.failure.set(codeErrorMessage(error, this.t()));
			this.spent.set(codeSpent(error));
			this.code.set('');
		} finally {
			this.loading.set(false);
		}
		if (this.failure() !== null) this.focusCode();
	}

	protected async again(): Promise<void> {
		if (this.loading() || this.left() > 0) return;
		this.failure.set(null);
		this.loading.set(true);
		try {
			const wait = await this.resend()();
			this.waitUntil.set(Date.now() + wait * 1000);
			this.now.set(Date.now());
			this.spent.set(false);
			this.code.set('');
			this.notice.set(this.t()('code.resent'));
		} catch (error) {
			this.failure.set(codeErrorMessage(error, this.t()));
		} finally {
			this.loading.set(false);
		}
		if (this.failure() === null) this.focusCode();
	}
}
