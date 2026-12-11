import { NgTemplateOutlet } from '@angular/common';
import { afterNextRender, ChangeDetectionStrategy, Component, input, signal, type TemplateRef } from '@angular/core';
import { errorMessage, getBridge, useTranslator, type BridgeMessages } from '@nebulr-group/bridge-angular/internal/core';
import { PasskeyManager } from '@nebulr-group/bridge-angular/internal/passkey-manager';
import { SecuritySettings as TwoStepAndPassword } from '@nebulr-group/bridge-angular/internal/security-settings';
import { ChangePassword } from '@nebulr-group/bridge-angular/internal/change-password';
import { PasswordRemoval } from '@nebulr-group/bridge-angular/internal/password-removal';
import { Alert } from '@nebulr-group/bridge-angular/internal/alert';
import { Spinner } from '@nebulr-group/bridge-angular/internal/spinner';

/**
 * Security settings, the second part of My profile: two-step verification (the ready-made `<bridge-security-settings>`,
 * TBP-848/869), one Password section (TBP-1141): with no password, "Set a password" by an emailed link; with one,
 * changing it, a link for someone who does not know the current one, and removing it where they may; and passkeys, when
 * the app offers them (`<bridge-passkey-manager>`). Every change wants a recent sign-in: when Bridge says the sign-in is
 * too old, the "confirm it is you" dialog asks for it, then the change goes on. Changing the password also asks for the
 * current one.
 *
 * `extra` is a place for more settings below these. Past "View as" sessions will go there once Bridge offers them: coming
 * later, nothing shows yet. The element is bridge-svelte's `<section class="bridge-profile-section">`: `class` and
 * `style` put on it stay on it.
 */
@Component({
	selector: 'bridge-profile-security-settings',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [NgTemplateOutlet, PasskeyManager, TwoStepAndPassword, ChangePassword, PasswordRemoval, Alert, Spinner],
	host: { class: 'bridge-profile-section', 'data-bridge-profile-security': '' },
	template: `
		<h4 class="bridge-profile-section-title">{{ t()('profile.security') }}</h4>
		@if (methods() === null) {
			<bridge-spinner [size]="16" />
		} @else {
			<div class="bridge-profile-setting" data-bridge-profile-two-step>
				<h5>{{ t()('security.heading') }}</h5>
				<bridge-security-settings [heading]="null" [showPassword]="false" [messages]="messages()" [onError]="onError()" />
			</div>
			@if (methods()!.includes('password') && passwordSet() === false) {
				<div class="bridge-profile-setting" data-bridge-profile-password="none">
					<h5>{{ t()('password.rowHeading') }}</h5>
					@if (removed() && !sent()) {<bridge-alert variant="success" data-bridge-password-removed>{{ t()('password.removed') }}</bridge-alert>}
					@if (sent()) {
						<bridge-alert variant="success" data-bridge-profile-password-sent>{{ t()('profile.password.setSent', { email: email() }) }}</bridge-alert>
					} @else {
						<p class="bridge-profile-hint">{{ t()('profile.password.noneText') }}</p>
						<button type="button" class="bridge-btn bridge-btn-secondary" data-bridge-profile-password-set (click)="sendPasswordLink()" [disabled]="sending()">
							@if (sending()) {<bridge-spinner [size]="16" />} {{ t()('profile.password.set') }}
						</button>
					}
					@if (failure()) {<bridge-alert variant="error">{{ failure() }}</bridge-alert>}
				</div>
			} @else if (methods()!.includes('password')) {
				<div class="bridge-profile-setting" data-bridge-profile-password>
					<h5>{{ t()('password.rowHeading') }}</h5>
					<bridge-change-password [heading]="null" [messages]="messages()" [onError]="onError()" />
					@if (failure()) {<bridge-alert variant="error">{{ failure() }}</bridge-alert>}
					@if (sent()) {
						<bridge-alert variant="success" data-bridge-profile-password-sent>{{ t()('profile.password.sent', { email: email() }) }}</bridge-alert>
					} @else {
						<p class="bridge-profile-hint">{{ t()('profile.password.forgot') }}</p>
						<button type="button" class="bridge-btn bridge-btn-secondary" data-bridge-profile-password-send (click)="sendPasswordLink()" [disabled]="sending()">
							@if (sending()) {<bridge-spinner [size]="16" />} {{ t()('profile.password.send') }}
						</button>
					}
					@if (passwordState()?.set) {
						<bridge-password-removal [password]="passwordState()!" [brief]="true" textClass="bridge-profile-hint" [messages]="messages()" [locale]="locale()" [onError]="onError()" [onRemoved]="passwordRemoved" />
					}
				</div>
			}
			@if (methods()!.includes('passkeys')) {
				<div class="bridge-profile-setting" data-bridge-passkeys-setting>
					<bridge-passkey-manager [showPassword]="false" [locale]="locale()" [messages]="messages()" [onError]="onError()" />
				</div>
			}
		}
		@if (extra()) {<ng-container [ngTemplateOutlet]="extra()!" />}
	`,
})
export class ProfileSecuritySettings {
	/** The address a password link goes to. */
	readonly email = input.required<string>();
	/** The language to show in. @default the app's */
	readonly locale = input<string | null | undefined>(undefined);
	/** More settings, below the others (past "View as" sessions: coming later). */
	readonly extra = input<TemplateRef<unknown> | null | undefined>();
	readonly onError = input<((error: unknown) => void) | undefined>(undefined);
	readonly messages = input<BridgeMessages | undefined>(undefined);

	protected readonly t = useTranslator(() => this.messages(), () => this.locale());
	protected readonly methods = signal<readonly string[] | null>(null);
	/** Whether the person has a password (TBP-1075): without one, "Set a password" by an emailed link, not "Change password". Null: not known (an older server), as before. */
	protected readonly passwordSet = signal<boolean | null>(null);
	/** Whether it may be removed now, and why not (TBP-862), for the one Password section (TBP-1141). */
	protected readonly passwordState = signal<{ set: boolean; removable: boolean; why?: string } | null>(null);
	/** Said once the password was removed here. */
	protected readonly removed = signal(false);
	protected readonly sending = signal(false);
	protected readonly sent = signal(false);
	protected readonly failure = signal<string | null>(null);

	constructor() {
		afterNextRender(() => {
			getBridge()
				.signIn.options()
				.then(
					(options) => this.methods.set(options.methods),
					() => this.methods.set([]),
				);
			getBridge()
				.passkeys.passwordState()
				.then(
					(state) => {
						this.passwordSet.set(state.set);
						this.passwordState.set(state);
					},
					() => this.passwordSet.set(null),
				);
		});
	}

	protected readonly passwordRemoved = (): void => {
		this.removed.set(true);
		this.sent.set(false);
		this.passwordSet.set(false);
		const state = this.passwordState();
		this.passwordState.set(state === null ? null : { ...state, set: false, removable: false });
	};

	protected async sendPasswordLink(): Promise<void> {
		if (this.sending()) return;
		this.sending.set(true);
		this.failure.set(null);
		try {
			await getBridge().password.forgot(this.email());
			this.sent.set(true);
		} catch (error) {
			this.failure.set(errorMessage(error, this.t()));
			this.onError()?.(error);
		} finally {
			this.sending.set(false);
		}
	}
}
