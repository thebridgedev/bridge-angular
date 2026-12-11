import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, input, signal, untracked } from '@angular/core';
import type { Member, MemberActions } from '@nebulr-group/bridge-auth-core';
import { assignRefusal, canManageTeam, errorMessage, getBridge, resource, rowActions, useTranslator } from '@nebulr-group/bridge-angular/internal/core';
import { Alert } from '@nebulr-group/bridge-angular/internal/alert';
import { Spinner } from '@nebulr-group/bridge-angular/internal/spinner';
import { ConfirmDialog } from '@nebulr-group/bridge-angular/internal/confirm-dialog';
import { EditMemberDialog } from '@nebulr-group/bridge-angular/internal/edit-member-dialog';
import { InviteDialog } from '@nebulr-group/bridge-angular/internal/invite-dialog';

const PAGE = 100;
const MAX = 500;

/**
 * The workspace's members, with search. Someone who may manage the team (the `teamManage` flag) also gets Add Member
 * and each row's actions: edit, enable or disable, and remove. Bridge decides every change; a refusal shows its
 * message. The list fetches again on Live notices about accounts.
 */
@Component({
	selector: 'bridge-member-list',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [Alert, Spinner, ConfirmDialog, EditMemberDialog, InviteDialog, NgTemplateOutlet],
	host: { '(document:click)': 'openMenu.set(null)', '(window:resize)': 'openMenu.set(null)', '(window:scroll)': 'openMenu.set(null)' },
	template: `
		<ng-template #addButton let-label>
			<button type="button" class="bridge-btn bridge-btn-primary" (click)="inviting.set(true)">{{ label }}</button>
		</ng-template>

		<div [class]="klass()" [attr.style]="styleText()" data-bridge-team-users [attr.data-loading]="list().loading">
			<div class="bridge-team-users-header">
				<h3 class="bridge-team-users-title">{{ t()('team.members.heading') }}</h3>
				@if (canManage()) {
					<ng-container [ngTemplateOutlet]="addButton" [ngTemplateOutletContext]="{ $implicit: t()('team.members.add') }" />
				}
			</div>

			<div class="bridge-team-form-group">
				<input
					type="search"
					class="bridge-input"
					data-bridge-team-search
					[attr.placeholder]="t()('team.members.search')"
					[attr.aria-label]="t()('team.members.search')"
					[value]="search()"
					(input)="search.set($any($event.currentTarget).value); onSearch()"
				/>
			</div>

			@if (failure()) {
				<div class="bridge-team-alert"><bridge-alert variant="error">{{ failure() }}</bridge-alert></div>
			} @else if (list().error) {
				<div class="bridge-team-alert"><bridge-alert variant="error">{{ errorMessage(list().error, t()) }}</bridge-alert></div>
			}

			@if (loadingList()) {
				<div class="bridge-team-loading">
					<bridge-spinner [size]="32" />
					<span>{{ t()('team.members.loading') }}</span>
				</div>
			} @else if (list().value !== null && members().length === 0) {
				<div class="bridge-team-empty">
					@if (query()) {
						<p>{{ t()('team.members.noMatch') }}</p>
					} @else {
						<p>{{ t()('team.members.empty') }}</p>
						@if (canManage()) {
							<ng-container [ngTemplateOutlet]="addButton" [ngTemplateOutletContext]="{ $implicit: t()('team.members.addFirst') }" />
						}
					}
				</div>
			} @else if (members().length > 0) {
				<div class="bridge-team-table-wrapper">
					<table class="bridge-team-table">
						<thead>
							<tr>
								<th>{{ t()('team.members.user') }}</th>
								<th>{{ t()('team.role') }}</th>
								<th>{{ t()('team.members.status') }}</th>
								@if (canManage()) {<th></th>}
							</tr>
						</thead>
						<tbody>
							@for (member of members(); track member.id) {
								@let off = isOff(member);
								<tr [attr.data-member-id]="member.id" [attr.data-loading]="busyId() === member.id">
									<td>
										<div class="bridge-team-user-cell">
											<div class="bridge-team-user-name">{{ nameOf(member) }}</div>
											<div class="bridge-team-user-email">{{ member.user.email }}</div>
										</div>
									</td>
									<td>
										<span class="bridge-team-badge">{{ member.role || '—' }}</span>
									</td>
									<td>
										<span class="bridge-team-status" [attr.data-state]="off ? 'disabled' : member.status">{{ statusLabel(member) }}</span>
									</td>
									@if (canManage()) {
										<td class="bridge-team-actions-cell">
											<div class="bridge-team-actions" data-bridge-team-actions>
												<button
													type="button"
													class="bridge-team-actions-trigger"
													[attr.aria-label]="t()('team.members.actions')"
													[attr.aria-expanded]="openMenu() === member.id"
													[disabled]="busyId() === member.id"
													(click)="toggleMenu($event, member)"
												>
													<svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
														<circle cx="8" cy="3" r="1.5" />
														<circle cx="8" cy="8" r="1.5" />
														<circle cx="8" cy="13" r="1.5" />
													</svg>
												</button>
												@if (openMenu() === member.id) {
													<div class="bridge-team-actions-menu" [attr.data-fixed]="menuAt() !== null" [attr.style]="menuAt() ? 'position: fixed; top: ' + menuAt()!.top + 'px; right: ' + menuAt()!.right + 'px;' : null">
														<button type="button" class="bridge-team-actions-item" data-bridge-action="edit" [disabled]="!row().edit.allowed" (click)="openEdit(member)">
															{{ t()('team.members.edit') }}
															@if (row().edit.reason) {<span class="bridge-team-actions-reason" data-bridge-action-reason>{{ row().edit.reason }}</span>}
														</button>
														<button type="button" class="bridge-team-actions-item" data-bridge-action="access" [disabled]="!row().access.allowed" (click)="setEnabled(member, off)">
															{{ off ? t()('team.members.enable') : t()('team.members.disable') }}
															@if (row().access.reason) {<span class="bridge-team-actions-reason" data-bridge-action-reason>{{ row().access.reason }}</span>}
														</button>
														<button
															type="button"
															class="bridge-team-actions-item bridge-team-actions-item--danger"
															data-variant="danger"
															data-bridge-action="remove"
															[disabled]="!row().remove.allowed"
															(click)="openRemove(member)"
														>
															{{ t()('team.members.remove') }}
															@if (row().remove.reason) {<span class="bridge-team-actions-reason" data-bridge-action-reason>{{ row().remove.reason }}</span>}
														</button>
													</div>
												}
											</div>
										</td>
									}
								</tr>
							}
						</tbody>
					</table>
				</div>
				@if (hasMore()) {
					<button type="button" class="bridge-btn bridge-btn-secondary" data-bridge-team-more [disabled]="list().loading" (click)="showMore()">
						{{ t()('team.showMore') }}
					</button>
				}
			}
		</div>

		@if (canManage()) {
			<bridge-invite-dialog [open]="inviting()" [onclose]="closeInvite" [oninvited]="refreshList" />

			<bridge-edit-member-dialog [open]="editing() !== null" [member]="editing()" [onclose]="closeEdit" [onupdated]="refreshList" />

			<bridge-confirm-dialog
				[open]="removing() !== null"
				[title]="t()('team.remove.title')"
				[message]="t()('team.remove.message', { name: removing() ? nameOf(removing()!) : t()('team.remove.thisMember') })"
				[detail]="removeDetail()"
				[error]="removeError()"
				[confirmLabel]="t()('team.members.remove')"
				variant="danger"
				[loading]="removeBusy()"
				[onconfirm]="confirmRemoveFn"
				[oncancel]="cancelRemove"
			/>
		}
	`,
})
export class MemberList {
	readonly onError = input<((error: unknown) => void) | undefined>(undefined);
	/** Classes for the list (bridge-svelte's `class`). */
	readonly klass = input<string | undefined>(undefined, { alias: 'class' });
	/** Inline style for the list (bridge-svelte's `style`). */
	readonly styleText = input<string | undefined>(undefined, { alias: 'style' });

	protected readonly t = useTranslator(() => undefined);
	protected readonly errorMessage = errorMessage;
	protected readonly canManage = canManageTeam();

	protected readonly search = signal('');
	protected readonly query = signal('');
	private readonly limit = signal(PAGE);
	protected readonly list = resource((client) => client.team.members.list({ limit: untracked(this.limit), search: untracked(this.query) || undefined }), ['accounts.']);

	protected readonly members = computed(() => this.list().value ?? []);
	protected readonly loadingList = computed(() => this.list().value === null && this.list().error === null);
	protected readonly hasMore = computed(() => this.members().length >= this.limit() && this.limit() < MAX);

	private timer: ReturnType<typeof setTimeout> | undefined;

	protected readonly openMenu = signal<string | null>(null);
	protected readonly busyId = signal<string | null>(null);
	protected readonly failure = signal<string | null>(null);
	protected readonly inviting = signal(false);
	protected readonly editing = signal<Member | null>(null);
	protected readonly removing = signal<Member | null>(null);
	protected readonly removeDetail = signal<string | null>(null);
	protected readonly removeError = signal<string | null>(null);
	protected readonly removeBusy = signal(false);

	// What the person may do to the member whose menu is open: Bridge's answer, asked each time a menu opens.
	private readonly menuActions = signal<{ id: string; actions: MemberActions | null } | null>(null);
	protected readonly row = computed(() => {
		const menu = this.menuActions();
		return rowActions(menu?.id === this.openMenu() ? menu?.actions : null);
	});

	// Where the open menu sits on the screen: fixed under its button, so the table's scrolling box never cuts it off.
	protected readonly menuAt = signal<{ top: number; right: number } | null>(null);

	protected readonly closeInvite = (): void => this.inviting.set(false);
	protected readonly closeEdit = (): void => this.editing.set(null);
	protected readonly cancelRemove = (): void => this.removing.set(null);
	protected readonly refreshList = (): void => void this.list.refresh();
	protected readonly confirmRemoveFn = (): void => void this.confirmRemove();

	constructor() {
		inject(DestroyRef).onDestroy(() => clearTimeout(this.timer));
	}

	protected readonly nameOf = (m: Member): string =>
		[m.user.firstName, m.user.lastName].filter((part) => part && part.trim() !== '').join(' ') || m.user.email;

	// A member whose access is off reads as disabled or suspended.
	protected readonly isOff = (m: Member): boolean => m.status === 'disabled' || m.status === 'suspended';

	protected onSearch(): void {
		clearTimeout(this.timer);
		this.timer = setTimeout(() => {
			this.query.set(this.search().trim());
			void this.list.refresh();
		}, 250);
	}

	protected showMore(): void {
		this.limit.set(Math.min(MAX, this.limit() + PAGE));
		void this.list.refresh();
	}

	protected statusLabel(m: Member): string {
		const t = this.t();
		if (this.isOff(m)) return t('team.status.disabled');
		if (m.status === 'active') return t('team.status.active');
		if (m.status === 'invited') return t('team.status.invited');
		// Any other status Bridge names reads as its own words.
		const words = m.status.replace(/_/g, ' ');
		return words.charAt(0).toUpperCase() + words.slice(1);
	}

	/** The counts in a deletion preview as one line, or null when it has none. */
	private previewLine(preview: unknown): string | null {
		if (preview === null || typeof preview !== 'object') return null;
		const p = preview as Record<string, unknown>;
		const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object';
		const source = [p['affects'], p['counts']].find(isObject) ?? p;
		const parts = Object.entries(source)
			.filter((entry): entry is [string, number] => typeof entry[1] === 'number' && entry[1] > 0)
			.map(([key, n]) => `${n.toLocaleString()} ${key.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').toLowerCase()}`);
		// The counted things are Bridge's own names for them, as words.
		return parts.length > 0 ? this.t()('team.remove.alsoRemoves', { items: parts.join(', ') }) : null;
	}

	private fail(error: unknown): string {
		this.onError()?.(error);
		// A refusal Bridge words for people (a member not theirs to act on): its heading and plain reason, not the keys.
		const refused = assignRefusal(error);
		return refused === null ? errorMessage(error, this.t()) : `${refused.heading}. ${refused.reason}`;
	}

	private async loadActions(member: Member): Promise<void> {
		this.menuActions.set({ id: member.id, actions: null });
		try {
			const actions = await getBridge().team.members.actions(member.id);
			if (this.menuActions()?.id === member.id) this.menuActions.set({ id: member.id, actions });
		} catch {
			// The answer is a courtesy: every action stays, and Bridge decides on save.
		}
	}

	protected toggleMenu(event: MouseEvent, member: Member): void {
		event.stopPropagation();
		this.openMenu.set(this.openMenu() === member.id ? null : member.id);
		const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
		this.menuAt.set({ top: box.bottom + 4, right: Math.max(0, window.innerWidth - box.right) });
		if (this.openMenu() !== null) void this.loadActions(member);
	}

	protected openEdit(member: Member): void {
		this.openMenu.set(null);
		this.editing.set(member);
	}

	protected async setEnabled(member: Member, enabled: boolean): Promise<void> {
		this.openMenu.set(null);
		this.failure.set(null);
		this.busyId.set(member.id);
		try {
			await getBridge().team.members.update(member.id, { enabled });
			await this.list.refresh();
		} catch (error) {
			this.failure.set(this.fail(error));
		} finally {
			this.busyId.set(null);
		}
	}

	protected async openRemove(member: Member): Promise<void> {
		this.openMenu.set(null);
		this.removing.set(member);
		this.removeDetail.set(null);
		this.removeError.set(null);
		try {
			const preview = await getBridge().team.members.deletionPreview(member.id);
			if (this.removing()?.id === member.id) this.removeDetail.set(this.previewLine(preview));
		} catch {
			// The preview is a courtesy: the removal itself reports a refusal.
		}
	}

	private async confirmRemove(): Promise<void> {
		const removing = this.removing();
		if (removing === null) return;
		const id = removing.id;
		this.removeBusy.set(true);
		this.removeError.set(null);
		try {
			await getBridge().team.members.remove(id);
			this.removing.set(null);
			await this.list.refresh();
		} catch (error) {
			this.removeError.set(this.fail(error));
		} finally {
			this.removeBusy.set(false);
		}
	}
}
