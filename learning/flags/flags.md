# Flags and route guards

Every gate in your app is a flag: a page, a link, a button. The flag's rule, set in Bridge, says why it is on for someone: a privilege, a plan feature, a rollout. Your code reads the flag, never the plan, and the owner changes who sees what in Bridge, without a deploy. The signed-in person's role and privileges are also available to app code, for display and your own choices. On the page they are never a security check: the server always checks again.

A flag Bridge has no result for is off (or gives the fallback you pass), so gates fail closed.

## Guarding routes

```ts
// src/app/app.config.ts
provideBridge({
  issuer: environment.bridgeIssuer,
  rules: [
    { match: '/', public: true },
    { match: '/docs/*', public: true },
    { match: '/reports', featureFlag: 'reports', redirectTo: '/' },
    { match: /^\/admin(\/|$)/, featureFlag: { all: ['admin-area', 'reports'] } },
  ],
});
```

- The rules guard every route your app has, with no `canActivate` to add: `provideBridge` runs them on every navigation.
- The first rule whose `match` fits the path decides. `match` is an exact path, a path with `*`, or a RegExp.
- `public: true` opens a route to visitors. Routes no rule matches need a signed-in person, unless `defaultAccess: 'public'`. A public route that no flag gates also skips the sign-in startup work (the stored sign-in, its renewal and the flag results), so marking your landing and marketing pages public is the faster choice: they show at once.
- A sign-in or flag problem at startup never breaks a page, marked or not: the visitor is treated as signed out and flags have their default values. A page that needs sign-in sends the visitor to sign in; a public page shows.
- `featureFlag` names one flag, `{ any: [...] }` or `{ all: [...] }`. While it is off, the person goes to `redirectTo` (default: your home page after sign-in).
- The guard runs again when the session or the flags change, so a flag turned off in Bridge closes an open page within a second.

For one route, `requireFlag` is a `CanActivateFn`:

```ts
// src/app/app.routes.ts
import { requireFlag } from '@nebulr-group/bridge-angular';

export const routes: Routes = [
  { path: 'reports', component: Reports, canActivate: [requireFlag('reports', { redirectTo: '/' })] },
];
```

Without `redirectTo`, the navigation is refused.

## Showing and hiding

```ts
import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { FeatureFlag } from '@nebulr-group/bridge-angular';

@Component({
  selector: 'app-nav',
  imports: [RouterLink, FeatureFlag],
  template: `
    <bridge-feature-flag key="reports">
      <a routerLink="/reports">Reports</a>
    </bridge-feature-flag>
  `,
})
export class Nav {}
```

What is inside is shown while the flag is on. To make it only while the flag is on, and to read the flag's value, put it in an `<ng-template>`:

```html
<bridge-feature-flag key="theme">
  <ng-template let-value>Theme {{ value }}</ng-template>
</bridge-feature-flag>
```

When a feature is off because the workspace's plan lacks it, `<bridge-feature-flag key="reports" [upgrade]="true">` shows a small upgrade prompt in its place, which opens the upgrade dialog. For your own wording, use `fallback`, an `<ng-template>` that gets the value and `off` (`reason`, `entitlement`, `why`, `openUpgrade`):

```html
<bridge-feature-flag key="reports" [fallback]="noReports">
  <app-reports />
</bridge-feature-flag>
<ng-template #noReports let-off="off">
  @if (off.reason === 'plan') {
    <button type="button" (click)="off.openUpgrade()">Upgrade for reports</button>
  }
</ng-template>
```

## In your code

```ts
import { Component } from '@angular/core';
import { flag, useFlag } from '@nebulr-group/bridge-angular';

@Component({
  selector: 'app-dashboard',
  template: `
    @if (reports.value) { <app-reports /> }
    <p>Theme: {{ theme() }}</p>
  `,
})
export class Dashboard {
  protected readonly reports = useFlag('reports');   // reports.value, reports.reason
  protected readonly theme = flag('theme', 'light'); // a signal: theme()
}
```

`flags` is the signal of every result, and `flagsStatus` says whether they have loaded.

## The standard flags

Bridge keeps these flags for every app, and the package's own screens gate on them. Their rules are yours to change in Bridge.

| Flag | On means | Used by |
|---|---|---|
| `bridge-billing-manage` | may choose a plan and open the billing portal | the plan picker, the portal button, the upgrade dialog |
| `bridge-team-manage` | may invite, change roles and remove members | the team panel |
| `bridge-app-active` | the app is active for this workspace | the paywall: while it is off, signed-in people go to the plan page |
| `bridge-audit-read` | may read the workspace's activity | the team panel's Activity tab |

To gate them on your own flags instead:

```ts
provideBridge({
  issuer: environment.bridgeIssuer,
  flags: { billingManage: 'can-pay', teamManage: 'can-admin', appActive: 'subscribed' },
});
```

`canManageBilling()` and `canManageTeam()` give the first two as signals, for your own screens.

## Hints

A rule may read values your page knows, such as a country. Pass them as hints:

```ts
provideBridge({ issuer: environment.bridgeIssuer, hints: { country: 'SE' } });
```

Who the person is always comes from their token, never from a hint.
