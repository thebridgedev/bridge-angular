import { afterNextRender, ChangeDetectionStrategy, Component, computed, DestroyRef, effect, ElementRef, inject, input, signal, viewChild } from '@angular/core';
import { isBridgeError, type RecheckMethod } from '@nebulr-group/bridge-auth-core';
import { errorMessage, FieldChecks, fieldValue, getBridge, useTranslator, type BridgeMessages } from '@nebulr-group/bridge-angular/internal/core';
import { Alert } from '@nebulr-group/bridge-angular/internal/alert';
import { PasswordInput } from '@nebulr-group/bridge-angular/internal/password-input';
import { Spinner } from '@nebulr-group/bridge-angular/internal/spinner';
import { FieldError } from '@nebulr-group/bridge-angular/internal/field-error';

/**
 * "Confirm it is you": the dialog an action that wants a recent sign-in opens. `<bridge-bootstrap>` renders it for
 * `confirmItIsYou()` and `withRecheck()`; use it directly to place it yourself.
 *
 * It is a modal over the page the person is on, never a navigation, so a form they were filling stays as it was. It
 * offers only the ways the app offers (`bridge.recheck.methods()`): their password, one of their passkeys, or a link
 * sent to their address, which this dialog waits for. `onconfirm` is called once the session is renewed; `oncancel`
 * when they close it. The element is bridge-svelte's `<dialog class="bridge-team-dialog bridge-recheck-dialog">`, inside
 * this one.
 */
@Component({
	selector: 'bridge-recheck-dialog',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [Alert, PasswordInput, Spinner, FieldError],
	template: `
		<dialog
			#dialog
			[class]="'bridge-team-dialog bridge-recheck-dialog' + (klass() ? ' ' + klass() : '')"
			[attr.style]="styleText() ?? null"
			data-bridge-recheck-dialog
			[attr.data-state]="waiting() ? 'waiting' : methods() === null ? 'loading' : 'ready'"
			aria-labelledby="bridge-recheck-dialog-title"
			(cancel)="$event.preventDefault(); cancel()"
		>
			<div class="bridge-team-dialog-content" data-bridge-auth-form>
				<h3 id="bridge-recheck-dialog-title" class="bridge-team-dialog-title">{{ t()('recheck.heading') }}</h3>
				<p class="bridge-team-dialog-message">{{ t()('recheck.intro') }}</p>

				@if (notice()) {<bridge-alert variant="info" data-bridge-recheck-notice>{{ notice() }}</bridge-alert>}
				@if (failure()) {<bridge-alert variant="error" data-bridge-recheck-error>{{ failure() }}</bridge-alert>}

				@if (methods() === null) {
					<div class="bridge-auth-settling" data-bridge-auth-settling><bridge-spinner [size]="24" /></div>
				} @else if (waiting()) {
					<div class="bridge-auth-settling" data-bridge-recheck-waiting>
						<bridge-spinner [size]="24" />
						<span>{{ t()('recheck.emailWaiting') }}</span>
					</div>
					<button type="button" class="bridge-btn bridge-btn-secondary" data-bridge-recheck-another (click)="anotherWay()">{{ t()('recheck.anotherWay') }}</button>
				} @else {
					@if (methods()!.length === 0 && failure() === null) {<bridge-alert variant="error">{{ t()('recheck.noMethods') }}</bridge-alert>}
					@if (passwordOffered()) {
						<form novalidate (submit)="withPassword($event)" data-bridge-recheck-password-form>
							<div class="bridge-form-group">
								<label for="recheck-password">{{ t()('field.password') }}</label>
								<bridge-password-input
									id="recheck-password"
									name="password"
									autocomplete="current-password"
									[placeholder]="t()('placeholder.password')"
									required
									[(value)]="password"
									[disabled]="loading()"
									[aria-invalid]="passwordProblem() ? 'true' : undefined"
									[aria-describedby]="passwordProblem() ? 'recheck-password-problem' : undefined"
									[showLabel]="t()('action.showPassword')"
									[hideLabel]="t()('action.hidePassword')"
								/>
								<bridge-field-error id="recheck-password-problem" field="password" [message]="passwordProblem()" />
							</div>
							<button type="submit" class="bridge-btn bridge-btn-primary" data-bridge-recheck-submit [disabled]="loading()">
								@if (loading()) {<bridge-spinner [size]="16" /> {{ t()('recheck.submitting') }}} @else {{{ t()('recheck.submit') }}}
							</button>
						</form>
					}
					@if (passkeyOffered()) {
						@if (passwordOffered()) {<div class="bridge-divider">{{ t()('magicLink.or') }}</div>}
						<button type="button" [class]="'bridge-btn ' + (primaryIs() === 'passkey' ? 'bridge-btn-primary' : 'bridge-btn-secondary')" data-bridge-recheck-passkey (click)="withPasskey()" [disabled]="loading()">
							{{ t()('recheck.passkey') }}
						</button>
					}
					@if (linkOffered()) {
						@if (passwordOffered() || passkeyOffered()) {<div class="bridge-divider">{{ t()('magicLink.or') }}</div>}
						<button type="button" [class]="'bridge-btn ' + (primaryIs() === 'link' ? 'bridge-btn-primary' : 'bridge-btn-secondary')" data-bridge-recheck-email (click)="withLink()" [disabled]="loading()">
							{{ t()('recheck.email') }}
						</button>
					}
				}

				<div class="bridge-form-footer">
					<button type="button" class="bridge-link" data-bridge-recheck-cancel (click)="cancel()">{{ t()('recheck.cancel') }}</button>
				</div>
			</div>
		</dialog>
	`,
})
export class RecheckDialog {
	/** Called once the person confirmed it is them. */
	readonly onconfirm = input<(() => void) | undefined>(undefined);
	/** Called when the person closes the dialog without confirming. */
	readonly oncancel = input<(() => void) | undefined>(undefined);
	readonly messages = input<BridgeMessages | undefined>(undefined);
	/** Classes for the dialog (bridge-svelte's `class`). */
	readonly klass = input<string | undefined>(undefined, { alias: 'class' });
	/** Inline style for the dialog (bridge-svelte's `style`). */
	readonly styleText = input<string | undefined>(undefined, { alias: 'style' });

	protected readonly t = useTranslator(() => this.messages());

	private readonly dialog = viewChild<ElementRef<HTMLDialogElement>>('dialog');
	protected readonly methods = signal<RecheckMethod[] | null>(null);
	protected readonly passkeySupported = signal(false);
	protected readonly password = signal('');
	protected readonly loading = signal(false);
	protected readonly waiting = signal(false);
	protected readonly failure = signal<string | null>(null);
	protected readonly notice = signal<string | null>(null);
	private waitFor: AbortController | null = null;
	private finished = false;

	protected readonly passwordOffered = computed(() => this.methods()?.includes('password') ?? false);
	protected readonly passkeyOffered = computed(() => this.passkeySupported() && (this.methods()?.includes('passkeys') ?? false));
	protected readonly linkOffered = computed(() => this.methods()?.includes('magicLink') ?? false);
	protected readonly primaryIs = computed(() => (this.passwordOffered() ? 'password' : this.passkeyOffered() ? 'passkey' : 'link'));

	constructor() {
		effect(() => {
			const dialog = this.dialog()?.nativeElement;
			// showModal is missing where there is no real dialog (a test's DOM): the dialog is then shown as it is.
			if (dialog && !dialog.open && typeof dialog.showModal === 'function') dialog.showModal();
		});
		afterNextRender(() => {
			const bridge = getBridge();
			bridge.recheck
				.methods()
				.then(async (offered) => {
					this.passkeySupported.set(offered.includes('passkeys') && (await bridge.passkeys.supported()));
					this.methods.set(offered);
				})
				.catch((error: unknown) => {
					this.methods.set([]);
					this.failure.set(errorMessage(error, this.t()));
				});
		});
		inject(DestroyRef).onDestroy(() => this.waitFor?.abort());
	}

	private confirmed(): void {
		if (this.finished) return;
		this.finished = true;
		this.onconfirm()?.();
	}

	protected cancel(): void {
		if (this.finished) return;
		this.finished = true;
		this.waitFor?.abort();
		this.oncancel()?.();
	}

	private fail(error: unknown): void {
		const t = this.t();
		if (isBridgeError(error, 'cancelled')) this.notice.set(t('recheck.passkeyCancelled'));
		else if (isBridgeError(error, 'not-supported')) this.failure.set(t('passkey.unsupported'));
		else if (isBridgeError(error) && error.code === 'no_passkey') this.failure.set(t('recheck.noPasskey'));
		else if (isBridgeError(error, 'wrong-credentials')) this.failure.set(t('recheck.wrongPassword'));
		else this.failure.set(errorMessage(error, t));
	}

	/** Runs one way of confirming; `work` answers false when it ended without confirming (the person chose another way). */
	private async attempt(work: () => Promise<boolean | void>): Promise<void> {
		if (this.loading()) return;
		this.failure.set(null);
		this.notice.set(null);
		this.loading.set(true);
		try {
			if ((await work()) !== false) this.confirmed();
		} catch (error) {
			this.waiting.set(false);
			this.fail(error);
		} finally {
			this.loading.set(false);
		}
	}

	// TBP-1085: a missing password is said under the field (never the browser's bubble or a greyed-out button); Enter shows
	// the same pressed and busy state as a click.
	private readonly checks = new FieldChecks();
	protected readonly passwordProblem = computed(() => this.checks.of('password', this.password()));

	protected withPassword(event: Event): void {
		event.preventDefault();
		if (this.loading()) return;
		const form = event.currentTarget as HTMLFormElement;
		this.password.set(fieldValue(form, 'password') ?? this.password());
		const password = this.password();
		if (!this.checks.check(form, { password: password ? undefined : this.t()('form.passwordMissing') }, { password })) return;
		void this.attempt(async () => {
			await getBridge().recheck.password(password);
			this.password.set('');
		});
	}

	protected withPasskey(): void {
		void this.attempt(() => getBridge().recheck.passkey());
	}

	/** Sends the link, then waits here: the page the link opens renews this session, and its tokens reach this tab. */
	protected withLink(): void {
		void this.attempt(async () => {
			const bridge = getBridge();
			await bridge.recheck.email();
			const stop = new AbortController();
			this.waitFor = stop;
			this.waiting.set(true);
			try {
				await bridge.recheck.emailOpened({ signal: stop.signal });
			} catch (error) {
				// Choosing another way, or closing the dialog, aborts the wait on purpose: that is not a failure.
				if (stop.signal.aborted && isBridgeError(error, 'cancelled')) return false;
				throw error;
			} finally {
				if (this.waitFor === stop) this.waitFor = null;
			}
			return undefined;
		});
	}

	protected anotherWay(): void {
		this.waitFor?.abort();
		this.waiting.set(false);
	}
}
