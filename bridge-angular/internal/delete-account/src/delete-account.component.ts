import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { Router } from '@angular/router';
import { isBridgeError } from '@nebulr-group/bridge-auth-core';
import { errorMessage, get, getBridge, useTranslator, user, withRecheck, type BridgeMessages } from '@nebulr-group/bridge-angular/internal/core';
import { Alert } from '@nebulr-group/bridge-angular/internal/alert';

/**
 * Deleting one's own account (TBP-985): what goes, said plainly, the person types their email to confirm, and a recent
 * sign-in is asked (the recheck dialog). Bridge refuses a workspace's last Owner, with its own words. Once deleted, the
 * person is signed out everywhere and `onDeleted` runs (default: the app's home).
 *
 * The element is bridge-svelte's `<div class="bridge-delete-account" data-bridge-delete-account>`.
 */
@Component({
	selector: 'bridge-delete-account',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [Alert],
	host: { class: 'bridge-delete-account', 'data-bridge-delete-account': '' },
	template: `
		<h3 class="bridge-step-title">Delete account</h3>
		@if (!open()) {
			<p class="bridge-step-desc">Deletes your account in this app for good: your workspaces' memberships, every sign-in and connected tool, and your personal data.</p>
			<button type="button" class="bridge-btn bridge-btn-danger" data-bridge-delete-account-start (click)="open.set(true)">Delete my account</button>
		} @else {
			<p class="bridge-step-desc" data-bridge-delete-account-warning>
				This cannot be undone. You leave every workspace of this app, every session and connected tool (CLI, AI assistants) stops, and the
				app's sign-in service erases what it keeps about you. Type your email, {{ email() }}, to confirm.
			</p>
			@if (failure()) {<bridge-alert variant="error" data-bridge-delete-account-error>{{ failure() }}</bridge-alert>}
			<form (submit)="$event.preventDefault(); remove()">
			<label class="bridge-label" for="bridge-delete-account-email">Your email</label>
			<input id="bridge-delete-account-email" class="bridge-input" type="email" autocomplete="off" [value]="typed()" (input)="typed.set($any($event.target).value)" [disabled]="busy()" />
			<div class="bridge-actions">
				<button type="submit" class="bridge-btn bridge-btn-danger" data-bridge-delete-account-confirm [disabled]="busy() || typed().trim().toLowerCase() !== email().toLowerCase() || email() === ''">Delete my account</button>
				<button type="button" class="bridge-link" (click)="open.set(false); typed.set(''); failure.set(null)" [disabled]="busy()">Cancel</button>
			</div>
			</form>
		}
	`,
})
export class DeleteAccount {
	/** Called once the account is deleted and the person signed out. Default: the app's home page. */
	readonly onDeleted = input<(() => void) | undefined>(undefined);
	readonly onError = input<((error: unknown) => void) | undefined>(undefined);
	readonly messages = input<BridgeMessages | undefined>(undefined);

	protected readonly t = useTranslator(() => this.messages());
	protected readonly open = signal(false);
	protected readonly typed = signal('');
	protected readonly busy = signal(false);
	protected readonly failure = signal<string | null>(null);
	// bridge-svelte reads the store once (`get(user)`), not as it changes.
	protected readonly email = computed(() => get(user)?.email ?? '');
	private readonly router = inject(Router);

	protected async remove(): Promise<void> {
		const email = this.email();
		if (this.busy() || email === '' || this.typed().trim().toLowerCase() !== email.toLowerCase()) return;
		this.busy.set(true);
		this.failure.set(null);
		try {
			await withRecheck(() => getBridge().me.delete());
			const onDeleted = this.onDeleted();
			if (onDeleted) onDeleted();
			else void this.router.navigateByUrl('/');
		} catch (error) {
			if (!isBridgeError(error, 'cancelled')) {
				this.failure.set(errorMessage(error, this.t()));
				this.onError()?.(error);
			}
		} finally {
			this.busy.set(false);
		}
	}
}
