# The Bridge for Angular

`@nebulr-group/bridge-angular` adds sign-in in your own pages, workspaces, flag-based route guards, plans and checkout, the team panel and live updates to an Angular app, with standalone components and signals, with one environment line and three small edits.

**Supported versions:** Angular 21 and 22 (peer ranges `@angular/core`, `@angular/common`, `@angular/router` and `@angular/platform-browser` `^21.0.0 || ^22.0.0`). Both are built and tested from the packed package before every publish.

> **This is the 1.0 alpha**, built from `@nebulr-group/bridge-svelte` 1.0.0-alpha.43 on `@nebulr-group/bridge-auth-core` 1.0.0-alpha.35 and the new Bridge API. It installs from the `alpha` tag. It runs in the browser and signs people in with email and password, passkeys, email codes and links, and the providers the app turns on. It works in zoneless apps.

**[The Bridge](https://thebridge.dev/?utm_source=npm&utm_medium=readme&utm_campaign=bridge-angular)** is a hosted backend for SaaS apps: sign-in, multi-tenant workspaces, Stripe subscriptions with plan limits, and feature flags, managed from one dashboard.

## Install

```sh
npm install @nebulr-group/bridge-angular@alpha
```

## The whole integration

```ts
// src/environments/environment.ts: the issuer from your app's settings in Bridge
export const environment = { bridgeIssuer: 'https://…/identity-access/apps/<your app id>' };
```

```ts
// src/app/app.config.ts
import { provideRouter } from '@angular/router';
import { provideBridge } from '@nebulr-group/bridge-angular';
import { environment } from '../environments/environment';
import { routes } from './app.routes';

export const appConfig = {
  providers: [
    provideRouter(routes),
    provideBridge({ issuer: environment.bridgeIssuer, rules: [{ match: '/', public: true }] }),
  ],
};
```

```ts
// src/app/app.routes.ts
import type { Routes } from '@angular/router';
import { BridgeAuthRoutes } from '@nebulr-group/bridge-angular';

export const routes: Routes = [
  { path: 'auth', children: BridgeAuthRoutes },
  // your own pages
];
```

```ts
// src/app/app.ts
import { Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { BridgeBootstrap } from '@nebulr-group/bridge-angular';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, BridgeBootstrap],
  template: `<bridge-bootstrap><router-outlet /></bridge-bootstrap>`,
})
export class App {}
```

There is no stylesheet to add: `provideBridge` adds Bridge's (in `@layer bridge`, so your CSS wins) before the first render. `styles: false` leaves it out.

In your app's settings in Bridge, add your app's address as a browser address and `https://<your app>/auth` as its email-links address.

The sign-in pages, the billing pages, the stylesheet and the screens' words in each language load when first needed, in chunks of their own, so a new app's first bundle stays under Angular's default size budget (about 475 kB on Angular 21). The pages and their parts are imported from `@nebulr-group/bridge-angular/auth`, `/profile`, `/billing` and `/team`; the main entry has what an app shows on every page.

### On your server

This package runs in the browser and has no server side, so it takes no app key. To check the token each call to your API carries, use a backend package: `@nebulr-group/bridge-nestjs`, or auth-core's `createBridgeServer` (both need your app's key and refuse to start without it).

## What it gives you

Components are standalone, with the bridge-svelte name as the class (the pages and their parts import from `/auth`, `/profile`, `/billing` or `/team`; the rest from the main entry) and `bridge-<name>` as the element (`SignInForm` is `<bridge-sign-in-form>`). Their inputs have bridge-svelte's prop names; callbacks (`onError`, `onDone`, …) are inputs that take a function; a snippet prop takes an `<ng-template>`; a two-way prop is a model (`[(value)]`).

| Area | Pieces |
|---|---|
| Setup | `provideBridge(config)` (the route rules, on every navigation, and the client), `<bridge-bootstrap>` (the upgrade and "confirm it is you" dialogs, notices, the deletion notice) |
| Sign-in | `BridgeAuthRoutes` (sign-in, sign-up, verify-email, forgot-password, set-password, invite, workspaces, handoff, profile, security, team, device, phone), `ProfileMenu`, `SignInForm`, `SignUpForm`, `VerifyEmail`, `ForgotPassword`, `SetPassword`, `InviteLanding`, `WorkspaceChooser`, `SignOutButton`, `ProfileName`, `RecheckDialog` with `withRecheck` and `confirmItIsYou` |
| Security settings | `PasskeyManager`, `ConnectedTools` |
| Gates | route `rules`, `FeatureFlag`, `useFlag`, `flag`, `requireFlag` (a `CanActivateFn`), the paywall: all on flag results, never a role or the plan |
| Billing | `BridgeBillingRoutes`, `PlanPicker`, `BillingPortalButton`, `SubscriptionStatus`, `BillingNotice`, `QuotaBanner`, `QuotaGate`, `Entitled`, `CheckoutNotice`, `UpgradeDialog`, `bridgeFetch` |
| Team | `TeamPanel`, `MemberList`, `InviteDialog`, `InviteList`, `EditMemberDialog`, `WorkspaceForm`, `ProfileForm` |
| State | `session`, `user`, `workspace`, `workspaces`, `me`, `flags`, `billing`, `plans`, `usage`, `liveStatus` (Angular signals, which also keep `subscribe`), `getBridge()` |
| Hand-off | `HandoffSignIn`, `readHandoff`, `handoffSignIn`: a sign-in page for a command-line tool |
| Hosted mode | `hosted: {}` in the config: `/auth/sign-in` sends people to the page Bridge hosts for the app, and `/auth/callback` finishes the sign-in when they come back |

All the guides: [the learning docs](../learning/README.md).

## License

MIT © Nebulr.

The providers' logos on the sign-in buttons are their owners' artwork, used unchanged under each owner's brand rules; see [NOTICE](NOTICE). The passkey icon is a trademark of FIDO Alliance, Inc. Built by [The Bridge](https://thebridge.dev/?utm_source=npm&utm_medium=readme&utm_campaign=bridge-angular).
