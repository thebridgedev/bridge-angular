import { afterNextRender, ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { isBridgeError, type MyLogin } from '@nebulr-group/bridge-auth-core';
import { cancelEmailChange, errorMessage, FieldChecks, fieldValue, loadLogin, newEmailProblem, providerName, startEmailChange, useTranslator, type BridgeMessages } from '@nebulr-group/bridge-angular/internal/core';
import { Alert } from '@nebulr-group/bridge-angular/internal/alert';
import { Spinner } from '@nebulr-group/bridge-angular/internal/spinner';
import { FieldError } from '@nebulr-group/bridge-angular/internal/field-error';

/**
 * The Email part of My profile: the address the person signs in with, and "Change email". A change asks for a recent
 * sign-in when Bridge wants one (the "confirm it is you" dialog), then waits for the link in the current inbox, then the
 * one in the new inbox; the old address works until both are opened. An address that Google or a company's sign-in
 * manages is read-only: "Managed by Google". The element is bridge-svelte's `<section class="bridge-profile-section">`:
 * `class` and `style` put on it stay on it.
 */
@Component({
	selector: 'bridge-email-settings',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [Alert, Spinner, FieldError],
	host: { class: 'bridge-profile-section', '[attr.data-bridge-profile-email]': 'state()' },
	template: `
		<h4 class="bridge-profile-section-title">{{ t()('profile.email.heading') }}</h4>
		@let current = login();
		@if (current === null) {
			@if (loadFailed()) {<bridge-alert variant="error">{{ loadFailed() }}</bridge-alert>} @else {<bridge-spinner [size]="16" />}
		} @else {
			<div class="bridge-team-form-group">
				<label for="bridge-profile-email">{{ t()('field.email') }}</label>
				<input id="bridge-profile-email" type="email" [value]="current.email" readonly data-bridge-profile-email-current />
			</div>
			@if (failure()) {<bridge-alert variant="error" data-bridge-profile-email-error>{{ failure() }}</bridge-alert>}

			@if (!offered()) {
				<!-- The issuer does not offer the change yet: the address only. -->
			} @else if (managed()) {
				<p class="bridge-profile-managed" data-bridge-profile-email-managed>
					<strong>{{ t()('profile.email.managed', { provider: provider() }) }}</strong>
					<span class="bridge-profile-hint">{{ t()('profile.email.managedHint', { provider: provider() }) }}</span>
				</p>
			} @else if (current.pendingChange) {
				<bridge-alert variant="info" [attr.data-bridge-profile-email-pending]="current.pendingChange.stage">
					{{ current.pendingChange.stage === 'current' ? t()('profile.email.checkCurrent', { email: current.email }) : t()('profile.email.checkNew', { email: current.pendingChange.newEmail }) }}
					{{ t()('profile.email.keepsWorking', { email: current.email }) }}
				</bridge-alert>
				<div class="bridge-team-form-actions">
					<button type="button" class="bridge-btn bridge-btn-secondary" data-bridge-profile-email-cancel-change (click)="cancel()" [disabled]="busy()">
						{{ t()('profile.email.cancelChange') }}
					</button>
				</div>
			} @else if (editing()) {
				<form class="bridge-team-form" novalidate (submit)="$event.preventDefault(); send($any($event.currentTarget))">
					<div class="bridge-team-form-group">
						<label for="bridge-profile-email-new">{{ t()('profile.email.new') }}</label>
						<input
							id="bridge-profile-email-new"
							name="email"
							type="email"
							autocomplete="email"
							[value]="next()"
							(input)="next.set($any($event.target).value)"
							[disabled]="busy()"
							[attr.aria-invalid]="nextProblem() ? 'true' : null"
							[attr.aria-describedby]="nextProblem() ? 'bridge-profile-email-new-problem' : null"
							data-bridge-profile-email-new
						/>
						<bridge-field-error id="bridge-profile-email-new-problem" field="email" [message]="nextProblem()" />
					</div>
					<div class="bridge-team-form-actions bridge-profile-actions">
						<button type="submit" class="bridge-btn bridge-btn-primary" data-bridge-profile-email-send [disabled]="busy()">
							@if (busy()) {<bridge-spinner [size]="16" />} {{ t()('profile.email.send') }}
						</button>
						<button type="button" class="bridge-btn bridge-btn-secondary" data-bridge-profile-email-cancel (click)="stopEditing()" [disabled]="busy()">{{ t()('profile.email.cancel') }}</button>
					</div>
				</form>
			} @else {
				<div class="bridge-team-form-actions">
					<button type="button" class="bridge-btn bridge-btn-secondary" data-bridge-profile-email-change (click)="editing.set(true)">
						{{ t()('profile.email.change') }}
					</button>
				</div>
			}
		}
	`,
})
export class EmailSettings {
	/** The address to show while Bridge cannot change it yet (an issuer that does not offer the change). */
	readonly email = input<string | undefined>(undefined);
	/** The language to show in. @default the app's */
	readonly locale = input<string | null | undefined>(undefined);
	/** Called after a change was asked for or cancelled, with the login as it is now. */
	readonly onChange = input<((login: MyLogin) => void) | undefined>(undefined);
	readonly onError = input<((error: unknown) => void) | undefined>(undefined);
	readonly messages = input<BridgeMessages | undefined>(undefined);

	protected readonly t = useTranslator(() => this.messages(), () => this.locale());
	protected readonly login = signal<MyLogin | null>(null);
	protected readonly loadFailed = signal<string | null>(null);
	/** False on an issuer that does not offer the change yet: the address shows, read-only, with nothing to press. */
	protected readonly offered = signal(true);
	protected readonly editing = signal(false);
	protected readonly next = signal('');
	protected readonly busy = signal(false);
	protected readonly failure = signal<string | null>(null);

	protected readonly managed = computed(() => {
		const login = this.login();
		return this.offered() && login !== null && (login.managedBy !== null || !login.emailChangeable);
	});
	protected readonly provider = computed(() => providerName(this.login()?.managedBy));
	protected readonly state = computed(() => {
		const login = this.login();
		return login === null ? 'loading' : !this.offered() ? 'not-offered' : this.managed() ? 'managed' : login.pendingChange ? `pending-${login.pendingChange.stage}` : this.editing() ? 'editing' : 'ready';
	});

	constructor() {
		afterNextRender(() => {
			loadLogin().then(
				(value) => this.login.set(value),
				(error: unknown) => {
					const email = this.email();
					if (isBridgeError(error, 'not-offered') && email !== undefined) {
						this.offered.set(false);
						this.login.set({ email, emailChangeable: false, managedBy: null, pendingChange: null });
						return;
					}
					this.loadFailed.set(errorMessage(error, this.t()));
					this.onError()?.(error);
				},
			);
		});
	}

	private fail(error: unknown): void {
		this.failure.set(isBridgeError(error, 'cancelled') ? null : errorMessage(error, this.t()));
		const login = this.login();
		if (isBridgeError(error, 'managed-by-provider') && login !== null) this.login.set({ ...login, emailChangeable: false, managedBy: error.provider });
		this.onError()?.(error);
	}

	// TBP-1085: what blocks the new address is said under its field (never a greyed-out button); Enter shows the same
	// pressed and busy state as a click.
	private readonly checks = new FieldChecks();
	protected readonly nextProblem = computed(() => this.checks.of('email', this.next()));

	protected async send(form: HTMLFormElement | null = null): Promise<void> {
		const login = this.login();
		if (this.busy() || login === null) return;
		const t = this.t();
		this.next.set(fieldValue(form, 'email') ?? this.next());
		const next = this.next();
		const problem = !next.trim() ? 'missing' : newEmailProblem(login.email, next);
		// A missing or malformed address is said under the field; the person's own address is refused above, as before.
		const message = problem === 'missing' ? t('form.emailMissing') : problem === 'invalid' ? t('profile.email.invalid') : undefined;
		this.failure.set(null);
		if (!this.checks.check(form, { email: message }, { email: next })) return;
		if (problem === 'same') {
			this.failure.set(t('profile.email.same'));
			return;
		}
		this.busy.set(true);
		this.failure.set(null);
		try {
			const changed = await startEmailChange(next);
			this.login.set(changed);
			this.editing.set(false);
			this.next.set('');
			this.onChange()?.(changed);
		} catch (error) {
			this.fail(error);
		} finally {
			this.busy.set(false);
		}
	}

	protected async cancel(): Promise<void> {
		if (this.busy()) return;
		this.busy.set(true);
		this.failure.set(null);
		try {
			const changed = await cancelEmailChange();
			this.login.set(changed);
			this.onChange()?.(changed);
		} catch (error) {
			this.fail(error);
		} finally {
			this.busy.set(false);
		}
	}

	protected stopEditing(): void {
		this.editing.set(false);
		this.next.set('');
		this.failure.set(null);
		this.checks.clear();
	}
}
