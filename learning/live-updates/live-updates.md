# Live updates

Bridge tells the page within about a second when something it shows has changed: a flag's rule, the team, the workspace, the plan. The package fetches it again, so screens stay current without a reload. It is on by default; `provideBridge({ issuer, live: false })` turns it off.

## What refreshes by itself

- **Flag results**, and with them `<bridge-feature-flag>`, `useFlag` and the route guard: a page whose flag was turned off closes.
- **The workspace list and profile** (`workspaces`, `me`).
- **Billing facts and plans** (`billing`, `plans`, `usage`), after a checkout, a plan change or a renewal.
- **The team panel**, when a member joins, changes or leaves.
- **The session**: a session ended from another device is noticed at once.

A notice never carries the data itself, only what changed. The page reads the data through the API, which checks who is asking.

## Your own screens

```ts
import { getBridge } from '@nebulr-group/bridge-angular';

const stop = getBridge().live.on('accounts.member_updated', () => reloadMyList());
```

Call `stop()` when your component is destroyed (with `inject(DestroyRef).onDestroy(stop)`). `live.on('*', …)` receives every notice. `bridge.live.many_changed` means several things changed or some notices were missed: fetch what you show again.

For data you keep for the page, `resource(load, notices)` does this for you. Angular has a `resource` of its own in `@angular/core`; if a file uses both, rename one on import:

```ts
import { resource as bridgeResource } from '@nebulr-group/bridge-angular';

export const projects = bridgeResource((bridge) => bridge.fetch('/api/projects').then((r) => r.json()), ['accounts.']);
```

It fetches when first shown, again when the person or workspace changes, and again on a matching notice. `projects` is a signal of `{ value, loading, error }` (read it with `projects()`), and `projects.refresh()` fetches it again now.

## The connection

`liveStatus` is `open`, `polling` (no socket; it checks every few seconds instead), `connecting`, `closed` or `off`. `<bridge-live-status-badge />` shows it, for development builds.
