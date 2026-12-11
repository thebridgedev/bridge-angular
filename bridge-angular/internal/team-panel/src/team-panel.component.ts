import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input, linkedSignal, untracked, type TemplateRef } from '@angular/core';
import { canManageTeam, canReadActivity, useTranslator } from '@nebulr-group/bridge-angular/internal/core';
import { ActivityList } from '@nebulr-group/bridge-angular/internal/activity-list';
import { InviteList } from '@nebulr-group/bridge-angular/internal/invite-list';
import { MemberList } from '@nebulr-group/bridge-angular/internal/member-list';
import { ProfileForm } from '@nebulr-group/bridge-angular/internal/profile-form';
import { WorkspaceForm } from '@nebulr-group/bridge-angular/internal/workspace-form';

export type TeamTabId = 'members' | 'invites' | 'activity' | 'workspace' | 'profile';
export type TeamTab = { id: TeamTabId; label: string };

/** What a `tabBar` template gets (`let-bar`). */
export interface TeamTabBarContext {
	readonly $implicit: { readonly tabs: TeamTab[]; readonly activeTab: string; readonly setTab: (id: string) => void };
}

/**
 * The team panel: members, pending invites, workspace settings and the person's own profile, as tabs. The Invites tab
 * shows only for someone who may manage the team (the `teamManage` flag). The Activity tab (the workspace's audit log)
 * shows only when the app turns it on (`showActivityTab`), and then only to those who may read the workspace's
 * activity (the `auditRead` flag: by default Owner and Admin). `tabBar` replaces the tabs. The element is
 * bridge-svelte's `<div data-bridge-team-panel>`.
 */
@Component({
	selector: 'bridge-team-panel',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [ActivityList, InviteList, MemberList, ProfileForm, WorkspaceForm, NgTemplateOutlet],
	host: { 'data-bridge-team-panel': '' },
	template: `
		@if (tabs().length > 1) {
			@if (tabBar()) {
				<ng-container [ngTemplateOutlet]="tabBar()!" [ngTemplateOutletContext]="{ $implicit: { tabs: tabs(), activeTab: activeTab(), setTab: setTabFn } }" />
			} @else {
				<nav class="bridge-team-tabs">
					@for (tab of tabs(); track tab.id) {
						<button type="button" class="bridge-team-tab" [attr.data-active]="activeTab() === tab.id" (click)="setTab(tab.id)">
							{{ tab.label }}
						</button>
					}
				</nav>
			}
		}

		<div class="bridge-team-tab-content">
			@if (activeTab() === 'members') {
				<bridge-member-list [onError]="onError()" />
			} @else if (activeTab() === 'invites') {
				<bridge-invite-list [onError]="onError()" />
			} @else if (activeTab() === 'activity') {
				<bridge-activity-list [onError]="onError()" />
			} @else if (activeTab() === 'workspace') {
				<bridge-workspace-form [onError]="onError()" />
			} @else if (activeTab() === 'profile') {
				<bridge-profile-form [onError]="onError()" />
			}
		</div>
	`,
})
export class TeamPanel {
	readonly defaultTab = input<TeamTabId>('members');
	readonly showInvitesTab = input(true);
	readonly showWorkspaceTab = input(true);
	readonly showProfileTab = input(true);
	/** The workspace's activity: who did what, and when. Off unless the app turns it on; shown on the `auditRead` flag. */
	readonly showActivityTab = input(false);
	readonly onError = input<((error: unknown) => void) | undefined>(undefined);
	readonly tabBar = input<TemplateRef<TeamTabBarContext> | null | undefined>();

	protected readonly t = useTranslator(() => undefined);
	private readonly canManage = canManageTeam();
	private readonly canRead = canReadActivity();

	// The tab chosen, starting at `defaultTab` as it was when the panel showed.
	private readonly chosen = linkedSignal<TeamTabId>(() => untracked(this.defaultTab));

	protected readonly tabs = computed(() => {
		const t = this.t();
		return [
			{ id: 'members', label: t('team.tab.members') } as TeamTab,
			this.showInvitesTab() && this.canManage() && ({ id: 'invites', label: t('team.tab.invites') } as TeamTab),
			this.showActivityTab() && this.canRead() && ({ id: 'activity', label: t('team.tab.activity') } as TeamTab),
			this.showWorkspaceTab() && ({ id: 'workspace', label: t('team.tab.workspace') } as TeamTab),
			this.showProfileTab() && ({ id: 'profile', label: t('team.tab.profile') } as TeamTab),
		].filter((tab): tab is TeamTab => Boolean(tab));
	});

	// A tab that is no longer offered (its flag turned off) falls back to the first.
	protected readonly activeTab = computed(() => (this.tabs().some((tab) => tab.id === this.chosen()) ? this.chosen() : (this.tabs()[0] as TeamTab).id));

	protected setTab(id: string): void {
		if (this.tabs().some((tab) => tab.id === id)) this.chosen.set(id as TeamTabId);
	}

	protected readonly setTabFn = (id: string): void => this.setTab(id);
}
