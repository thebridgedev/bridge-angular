import { ChangeDetectionStrategy, Component, input, signal } from '@angular/core';
import { isBridgeError } from '@nebulr-group/bridge-auth-core';
import { errorMessage, getBridge, useTranslator, type BridgeMessages } from '@nebulr-group/bridge-angular/internal/core';
import { Alert } from '@nebulr-group/bridge-angular/internal/alert';
import { Spinner } from '@nebulr-group/bridge-angular/internal/spinner';

/**
 * Removing the signed-in person's password (TBP-862), where they may: a passkey and a proven address are their way in
 * without it. Asked to be confirmed first. Passkeys' password row and My profile's one Password section (TBP-1141) both
 * place it. `brief`: without the line that the person can sign in with their password (the section says it already).
 * The element is bridge-svelte's `<div class="bridge-password-removal">`.
 */
@Component({
	selector: 'bridge-password-removal',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [Alert, Spinner],
	host: { class: 'bridge-password-removal', 'data-bridge-password-removal': '' },
	template: `
		@if (confirming()) {
			<p [attr.class]="textClass() ?? null" data-bridge-password-remove-confirm>{{ t()('password.removeConfirm') }}</p>
			<button type="button" class="bridge-btn bridge-btn-primary" data-bridge-password-remove-yes (click)="remove()" [disabled]="busy()">@if (busy()) {<bridge-spinner [size]="16" />} {{ t()('password.remove') }}</button>
			<button type="button" class="bridge-link" (click)="confirming.set(false)" [disabled]="busy()">{{ t()('passkey.offerLater') }}</button>
		} @else {
			@if (!brief()) {<p [attr.class]="textClass() ?? null">{{ t()('password.rowText') }}</p>}
			@if (password().removable) {
				<button type="button" class="bridge-btn bridge-btn-secondary" data-bridge-password-remove (click)="confirming.set(true)" [disabled]="busy()">{{ t()('password.remove') }}</button>
			} @else if (password().why === 'no_passkey') {
				<p [attr.class]="textClass() ?? 'bridge-passkey-meta'" data-bridge-password-needs-passkey>{{ t()('password.removeNeedsPasskey') }}</p>
			} @else if (password().why === 'address_not_proven') {
				<p [attr.class]="textClass() ?? 'bridge-passkey-meta'" data-bridge-password-needs-email>{{ t()('password.removeNeedsEmail') }}</p>
			}
		}
		@if (failure()) {<bridge-alert variant="error" data-bridge-password-remove-error>{{ failure() }}</bridge-alert>}
	`,
})
export class PasswordRemoval {
	/** Whether the password may go now, and why not (`no_passkey`, `address_not_proven`). */
	readonly password = input.required<{ readonly removable: boolean; readonly why?: string }>();
	/** Without the line "You can sign in with your password". @default false */
	readonly brief = input(false);
	/** The class of its lines of text. @default "bridge-passkey-meta" for the reasons */
	readonly textClass = input<string | undefined>(undefined);
	readonly onRemoved = input<(() => void) | undefined>(undefined);
	readonly onError = input<((error: unknown) => void) | undefined>(undefined);
	readonly messages = input<BridgeMessages | undefined>(undefined);
	readonly locale = input<string | null | undefined>(undefined);

	protected readonly t = useTranslator(() => this.messages(), () => this.locale());
	protected readonly confirming = signal(false);
	protected readonly busy = signal(false);
	protected readonly failure = signal<string | null>(null);

	protected async remove(): Promise<void> {
		if (this.busy()) return;
		this.busy.set(true);
		this.failure.set(null);
		try {
			await getBridge().passkeys.removePassword();
			this.confirming.set(false);
			this.onRemoved()?.();
		} catch (error) {
			if (isBridgeError(error, 'conflict') && error.code === 'no_passkey') this.failure.set(this.t()('password.removeNeedsPasskey'));
			else this.failure.set(errorMessage(error, this.t()));
			this.onError()?.(error);
		} finally {
			this.busy.set(false);
		}
	}
}
