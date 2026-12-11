import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import type { Invite } from '@nebulr-group/bridge-auth-core';
import { canManageTeam, errorMessage, getBridge, resource, useTranslator } from '@nebulr-group/bridge-angular/internal/core';
import { Alert } from '@nebulr-group/bridge-angular/internal/alert';
import { Spinner } from '@nebulr-group/bridge-angular/internal/spinner';

// Accepted, revoked and expired invites are history, not pending.
const DONE = new Set(['accepted', 'revoked', 'expired']);

/**
 * The workspace's pending invites. Someone who may manage the team (the `teamManage` flag) can send one again (the old
 * link stops working) or revoke it. The list fetches again on Live notices about accounts. The element is
 * bridge-svelte's `<div data-bridge-team-invites>`.
 */
@Component({
	selector: 'bridge-invite-list',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [Alert, Spinner],
	host: { 'data-bridge-team-invites': '', '[attr.data-loading]': 'invites().loading' },
	template: `
		<div class="bridge-team-users-header">
			<h3 class="bridge-team-users-title">{{ t()('team.invites.heading') }}</h3>
		</div>

		@if (failure()) {
			<div class="bridge-team-alert"><bridge-alert variant="error">{{ failure() }}</bridge-alert></div>
		} @else if (invites().error) {
			<div class="bridge-team-alert"><bridge-alert variant="error">{{ errorMessage(invites().error, t()) }}</bridge-alert></div>
		}
		@if (notice()) {
			<div class="bridge-team-alert"><bridge-alert variant="success">{{ notice() }}</bridge-alert></div>
		}

		@if (loadingList()) {
			<div class="bridge-team-loading">
				<bridge-spinner [size]="32" />
				<span>{{ t()('team.invites.loading') }}</span>
			</div>
		} @else if (invites().value !== null && pending().length === 0) {
			<div class="bridge-team-empty">
				<p>{{ t()('team.invites.empty') }}</p>
			</div>
		} @else if (pending().length > 0) {
			<div class="bridge-team-table-wrapper">
				<table class="bridge-team-table">
					<thead>
						<tr>
							<th>{{ t()('team.email') }}</th>
							<th>{{ t()('team.role') }}</th>
							<th>{{ t()('team.invites.expires') }}</th>
							@if (canManage()) {<th></th>}
						</tr>
					</thead>
					<tbody>
						@for (invite of pending(); track invite.id) {
							@let busy = busyId() === invite.id;
							<tr [attr.data-invite-id]="invite.id" [attr.data-state]="invite.state" [attr.data-loading]="busy">
								<td><span class="bridge-team-user-email">{{ invite.email }}</span></td>
								<td><span class="bridge-team-badge">{{ invite.role || '—' }}</span></td>
								<td>{{ day(invite.expiresAt) }}</td>
								@if (canManage()) {
									<td class="bridge-team-actions-cell">
										<div class="bridge-team-actions" data-bridge-team-actions>
											<button type="button" class="bridge-btn bridge-btn-secondary" [disabled]="busyId() !== null" (click)="resend(invite)">
												{{ t()('team.invites.resend') }}
											</button>
											<button type="button" class="bridge-btn-danger-sm" data-variant="danger" [disabled]="busyId() !== null" (click)="revoke(invite)">
												{{ t()('team.invites.revoke') }}
											</button>
										</div>
									</td>
								}
							</tr>
						}
					</tbody>
				</table>
			</div>
		}
	`,
})
export class InviteList {
	readonly onError = input<((error: unknown) => void) | undefined>(undefined);

	protected readonly t = useTranslator(() => undefined);
	protected readonly errorMessage = errorMessage;
	protected readonly canManage = canManageTeam();
	protected readonly invites = resource((client) => client.team.invites.list(), ['accounts.']);

	protected readonly pending = computed(() => (this.invites().value ?? []).filter((invite) => !DONE.has(invite.state)));
	protected readonly loadingList = computed(() => this.invites().value === null && this.invites().error === null);

	protected readonly busyId = signal<string | null>(null);
	protected readonly failure = signal<string | null>(null);
	protected readonly notice = signal<string | null>(null);

	private async act(invite: Invite, run: () => Promise<unknown>, done: string): Promise<void> {
		this.busyId.set(invite.id);
		this.failure.set(null);
		this.notice.set(null);
		try {
			await run();
			this.notice.set(done);
			await this.invites.refresh();
		} catch (error) {
			this.failure.set(errorMessage(error, this.t()));
			this.onError()?.(error);
		} finally {
			this.busyId.set(null);
		}
	}

	protected resend(invite: Invite): void {
		const fields = invite.role ? { email: invite.email, role: invite.role } : { email: invite.email };
		void this.act(invite, () => getBridge().team.invites.create(fields), this.t()('team.invites.resent', { email: invite.email }));
	}

	protected revoke(invite: Invite): void {
		void this.act(invite, () => getBridge().team.invites.revoke(invite.id), this.t()('team.invites.revoked', { email: invite.email }));
	}

	protected day(iso: string): string {
		const date = new Date(iso);
		return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString();
	}
}
