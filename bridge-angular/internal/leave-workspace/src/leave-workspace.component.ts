import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { Router } from '@angular/router';
import { isBridgeError, type BridgeError } from '@nebulr-group/bridge-auth-core';
import { errorMessage, getBridge, showNotice, withRecheck, type BridgeTranslator } from '@nebulr-group/bridge-angular/internal/core';
import { Alert } from '@nebulr-group/bridge-angular/internal/alert';
import { Spinner } from '@nebulr-group/bridge-angular/internal/spinner';

/**
 * My profile's last card (TBP-1148, owner 3 Dec 2026): the person removes their own user from the workspace they are
 * signed in to, and only that one. It says so, names the workspace, and asks once more before it acts; Bridge asks for a
 * recent sign-in (the recheck dialog). The workspace's only Owner is refused, with the workspace named. Once removed, the
 * person is signed out (their access there ended at Bridge), a short notice says what happened, and they go to the app's
 * home, which sends them to sign in. Deleting the whole account stays the app owner's action. The element is
 * bridge-svelte's `<section class="bridge-profile-section">`.
 */
@Component({
	selector: 'bridge-leave-workspace',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [Alert, Spinner],
	host: { class: 'bridge-profile-section', '[attr.data-bridge-profile-leave]': 'confirming() ? "confirming" : "ready"' },
	template: `
		<h4 class="bridge-profile-section-title">{{ t()('leave.heading') }}</h4>
		<p class="bridge-step-desc" data-bridge-profile-leave-intro>{{ t()('leave.intro', { workspace: name() }) }}</p>
		@if (failure()) {<bridge-alert variant="error" data-bridge-profile-leave-error>{{ failure() }}</bridge-alert>}
		@if (!confirming()) {
			<button type="button" class="bridge-btn bridge-btn-danger" data-bridge-profile-leave-start (click)="confirming.set(true)">{{ t()('leave.start', { workspace: name() }) }}</button>
		} @else {
			<div role="alertdialog" [attr.aria-label]="t()('leave.heading')" data-bridge-profile-leave-confirm>
				<p class="bridge-step-desc">{{ t()('leave.confirm', { workspace: name() }) }}</p>
				<div class="bridge-actions">
					<button type="button" class="bridge-btn bridge-btn-danger" data-bridge-profile-leave-confirm-button (click)="leave()" [disabled]="busy()">
						@if (busy()) {<bridge-spinner [size]="16" />} {{ t()('leave.confirmButton') }}
					</button>
					<button type="button" class="bridge-btn bridge-btn-secondary" (click)="confirming.set(false); failure.set(null)" [disabled]="busy()">{{ t()('tools.cancel') }}</button>
				</div>
			</div>
		}
	`,
})
export class LeaveWorkspace {
	/** The workspace the person is signed in to. */
	readonly workspace = input.required<{ readonly id: string; readonly name: string | null }>();
	readonly t = input.required<BridgeTranslator>();
	readonly onError = input<((error: unknown) => void) | undefined>(undefined);

	private readonly router = inject(Router);
	protected readonly name = computed(() => this.workspace().name ?? this.workspace().id);
	protected readonly confirming = signal(false);
	protected readonly busy = signal(false);
	protected readonly failure = signal<string | null>(null);

	protected async leave(): Promise<void> {
		if (this.busy()) return;
		const t = this.t();
		const name = this.name();
		this.busy.set(true);
		this.failure.set(null);
		try {
			await withRecheck(() => getBridge().workspaces.leave(this.workspace().id));
			showNotice(t('leave.done', { workspace: name }));
			void this.router.navigateByUrl('/');
		} catch (error) {
			if (!isBridgeError(error, 'cancelled')) {
				this.failure.set(isBridgeError(error) && (error as BridgeError).status === 409 ? t('leave.onlyOwner', { workspace: name }) : errorMessage(error, t));
				this.onError()?.(error);
			}
		} finally {
			this.busy.set(false);
		}
	}
}
