# The Bridge for Angular

`@nebulr-group/bridge-angular` adds sign-in in your own pages, workspaces, flag-based route guards, plans and checkout, the team panel and live updates to an Angular app, with standalone components and signals, with one environment line and three small edits.

**Supported versions:** Angular 21 and 22 (peer ranges `@angular/core`, `@angular/common`, `@angular/router` and `@angular/platform-browser` `^21.0.0 || ^22.0.0`). Both are built and tested from the packed package before every publish.

> **This is the 1.0 alpha**, built from `@nebulr-group/bridge-svelte` 1.0.0-alpha.50 and its server sign-in session, on `@nebulr-group/bridge-auth-core` 1.0.0-alpha.41 and the new Bridge API. It installs from the `alpha` tag. It runs in the browser, or renders pages on the server with the server sign-in session (**an app that renders pages on the server now needs a session secret**, see below), and signs people in with email and password, passkeys, email codes and links, and the providers the app turns on. It works in zoneless apps.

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

### Pages rendered on the server

With Angular SSR (`ng new --ssr`), the server signs people in itself (TBP-1319): the session lives in two cookies the page cannot read, so a page rendered on the server, and the very first page after sign-in, know who is signed in, and a signed-out visitor never gets a protected page's HTML. **An app that renders pages on the server now needs a session secret**: your app's own, at least 32 characters, separate from the app key. Without it `bridgeSession` refuses to start (never while `ng build` loads `server.ts`).

```ts
// src/app/app.routes.server.ts: render every page on the server (`ng new --ssr` prerenders them, and Bridge's pages
// cannot be prerendered: the build fails on them)
export const serverRoutes: ServerRoute[] = [{ path: '**', renderMode: RenderMode.Server }];

// src/server.ts: BRIDGE_ISSUER, BRIDGE_APP_KEY and BRIDGE_SESSION_SECRET from the server's environment
import { bridgeSession } from '@nebulr-group/bridge-angular/server';

app.use(bridgeSession()); // after express.static, before Angular's handler
app.use((req, res, next) => {
  angularApp
    .handle(req, { bridge: res.locals['bridge'] }) // who is signed in, for the render
    .then((response) => (response ? writeResponseToNodeResponse(response, res) : next()))
    .catch(next);
});
```

To keep prerendering some of your own public pages, list them with `RenderMode.Prerender` before `'**'` (a prerendered page knows nobody). Register `https://<your app>/auth/session/callback` as a sign-in return. `provideBridge` needs nothing more: on the server its route rules decide the page, and calls with `HttpClient` to your own API carry the person's token. See [Your server](../learning/server/server.md#pages-rendered-on-the-server-the-sign-in-session).

### On your server

To check the token each call to your API carries, use a backend package: `@nebulr-group/bridge-nestjs`, or auth-core's `createBridgeServer` (both need your app's key and refuse to start without it).

### Hints that reach route rules

A flag's rule can read a hint your app knows (`dashboard-preview` with the rule `betaEnrolled eq true`). Route hints come from two functions: `provideBridge({ hints: async ({ workspace }) => ({ betaEnrolled: ... }) })` in the browser, asked before the first flag load and at every workspace switch, and `bridgeSession({ hints: async (req, actor) => ({ betaEnrolled: actor?.workspaceId ? await db.isBetaEnrolled(actor.workspaceId) : false }) })` on the server, asked once per request before the page is decided there. Keep them quick and cached per workspace; one that throws or takes longer than `hintsTimeoutMs` (2000) leaves the route closed. `getBridge().flags.setHints(...)` is for things that change on a page and never affects a route rule. Browser hints can be changed by the visitor, so a route that protects data is decided on the server with the server's hints. Who the person is always comes from the token. More in [Feature flags](https://github.com/thebridgedev/bridge-angular/blob/v1/learning/flags/flags.md#hints).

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
| Server | `@nebulr-group/bridge-angular/server`: `bridgeSession(options)`, the server sign-in session for pages rendered on the server (with `hints` for the page rules) |
| Hosted mode | `hosted: {}` in the config: `/auth/sign-in` sends people to the page Bridge hosts for the app, and `/auth/callback` finishes the sign-in when they come back |

All the guides: [the learning docs](../learning/README.md).

## License

MIT © Nebulr.

The providers' logos on the sign-in buttons are their owners' artwork, used unchanged under each owner's brand rules; see [NOTICE](NOTICE). The passkey icon is a trademark of FIDO Alliance, Inc. Built by [The Bridge](https://thebridge.dev/?utm_source=npm&utm_medium=readme&utm_campaign=bridge-angular).
