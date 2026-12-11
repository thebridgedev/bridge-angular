# The team panel

`<bridge-team-panel />` lets people see who is in their workspace, invite others, change roles, remove members, and edit the workspace and their own profile. `BridgeAuthRoutes` already serves it at `/auth/team`; place it on a page of your own like this:

```ts
// src/app/settings/team-page.ts
import { Component } from '@angular/core';
import { TeamPanel } from '@nebulr-group/bridge-angular/team';

@Component({
  selector: 'app-team-page',
  imports: [TeamPanel],
  template: `<bridge-team-panel />`,
})
export class TeamPage {}
```

Everyone sees the member list and their own profile. Inviting, changing roles, removing members and editing the workspace need the `bridge-team-manage` flag, whose rule in Bridge says who has it. Bridge checks every change again, so a person without the right is refused even if they reach the action another way, and the panel shows Bridge's reason.

## Tabs

| Tab | What it does |
|---|---|
| Members | The workspace's members, with search; edit a member's role or disable them; remove a member after showing what that removes |
| Invites | Pending invites; send one again (the old link stops working) or revoke it. An invite lasts 30 days |
| Workspace | The workspace's name and logo |
| Profile | The person's own name and phone number |

`defaultTab` picks the tab that opens first (`members`, `invites`, `activity`, `workspace` or `profile`), and `[showInvitesTab]`, `[showWorkspaceTab]` and `[showProfileTab]` set to `false` leave a tab out. `[showActivityTab]="true"` adds an Activity tab (who did what, and when), shown to people with the `bridge-audit-read` flag.

The roles offered when inviting or editing are the ones the person may give. Bridge emails the invite's link to your app's email-links address, where `/auth/invite` takes it (see [Sign-in pages](../sign-in/sign-in.md)). Without an email-links address in your app's settings, sending is refused with a message saying so, and nothing is sent. A workspace can send 50 invites an hour and 200 a day. There is no seat check in the browser: a workspace at its member limit gets Bridge's refusal, with an upgrade path if the plan allows more.

## The pieces

`MemberList`, `InviteDialog`, `InviteList`, `EditMemberDialog`, `ConfirmDialog`, `WorkspaceForm` and `ProfileForm` (`<bridge-member-list>`, `<bridge-invite-dialog>`, `<bridge-invite-list>`, `<bridge-edit-member-dialog>`, `<bridge-confirm-dialog>`, `<bridge-workspace-form>`, `<bridge-profile-form>`) are the panel's parts, to place on your own pages. Each takes `class` and `style`, and the panel refreshes within a second when a member joins, changes or leaves (see [Live updates](../live-updates/live-updates.md)).

The dialogs open with `[open]` and tell you they closed through a function input, `onclose`:

```ts
import { Component, signal } from '@angular/core';
import { InviteDialog } from '@nebulr-group/bridge-angular/team';

@Component({
  selector: 'app-invite-button',
  imports: [InviteDialog],
  template: `
    <button type="button" (click)="inviting.set(true)">Invite</button>
    <bridge-invite-dialog [open]="inviting()" [onclose]="close" />
  `,
})
export class InviteButton {
  protected readonly inviting = signal(false);
  protected readonly close = () => this.inviting.set(false);
}
```

For your own screens, the client has the same calls:

```ts
import { getBridge } from '@nebulr-group/bridge-angular';

const members = await getBridge().team.members.list({ search: 'ann' });
await getBridge().team.invites.create({ email: 'ann@example.com', role: 'MEMBER' });
```
