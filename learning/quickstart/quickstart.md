# Quickstart

`@nebulr-group/bridge-angular` puts The Bridge into an Angular app: sign-in, sign-up and password pages in your own app, workspaces, flags and route guards, plans and checkout, the team panel, and live updates. It needs one setting, the issuer.

This is the 1.0 alpha. It runs in the browser and signs people in with email and password, passkeys, email codes and links, and the providers your app turns on. It works in zoneless apps.

## Angular 21 or 22

bridge-angular works on Angular 21 and Angular 22. Its components are standalone and its state is signals. The files below are the same on both.

With Angular SSR, nothing is signed in on the server: the page renders as for a visitor, and the browser's own first navigation runs the route guard.

## 1. Install

```sh
npm install @nebulr-group/bridge-angular@alpha
```

## 2. Set the issuer

Copy the issuer from your app's settings in Bridge into your environment file (`ng generate environments` makes one if your app has none):

```ts
// src/environments/environment.ts
export const environment = {
  bridgeIssuer: 'https://…/identity-access/apps/<your app id>',
};
```

The issuer must be an `https` address. Only on your own machine may it be `http://localhost`.

The issuer is the one setting the browser needs. Your server's key never goes in an environment file of the app: see [Your server](../server/server.md).

In your app's settings in Bridge, also add:

- your app's address (`https://app.example.com`, and `http://localhost:4200` while developing) as a **browser address**, so your pages may call Bridge;
- `https://app.example.com/auth` as the **email-links address**, so links in Bridge's emails (finishing sign-up, resetting a password, invites, passkey setup) land on your sign-in pages. [Sign-in pages](../sign-in/sign-in.md#email-links) says which page each link opens and how your settings decide where it opens.
- optionally, an address with the **sign-out** use (`https://app.example.com/goodbye`): where people land after signing out. Without one they land on your sign-in page.

## 3. Edit three files, and add the stylesheet

```ts
// src/app/app.config.ts
import type { ApplicationConfig } from '@angular/core';
import { provideRouter } from '@angular/router';
import { provideBridge } from '@nebulr-group/bridge-angular';
import { environment } from '../environments/environment';
import { routes } from './app.routes';

export const appConfig: ApplicationConfig = {
  providers: [
    provideRouter(routes),
    provideBridge({
      issuer: environment.bridgeIssuer,
      rules: [{ match: '/', public: true }],
    }),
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

You add no stylesheet: `provideBridge` adds Bridge's (in `@layer bridge`, so your own CSS wins) after your app's first bundle and before the first render. `styles: false` in its config leaves it out, for an app that styles everything itself.

Every page is now protected except `/`, and `/auth/sign-in`, `/auth/sign-up` and the other sign-in pages work. A visitor who opens a protected page is sent to sign-in and comes back to it afterwards. You add no guard to your routes: `provideBridge` runs the rules on every navigation.

The sign-in pages, the billing pages and the screens' words in each language load when first needed, in chunks of their own, so a new app's first bundle stays under Angular's default size budget.

## What to read next

- [Sign-in pages](../sign-in/sign-in.md): each page, the workspace choice, email links, sign-out, and the language.
- [Flags and route guards](../flags/flags.md): gating pages, links and buttons.
- [Billing](../billing/billing.md): plans, checkout, the portal, and plan limits.
- [The team panel](../team/team.md).
- [Your server](../server/server.md): checking tokens on your API, with a backend package.
- [Live updates](../live-updates/live-updates.md).
- [Theming](../theming/theming.md): making Bridge's pages look like your app.
- [Hand-off mode](../handoff/handoff.md): a sign-in page for a command-line tool.

## All settings

```ts
provideBridge({
  issuer,                 // required: environment.bridgeIssuer
  rules,                  // route rules, first match wins
  defaultAccess,          // 'protected' (default) or 'public' for routes no rule matches
  auth: { base, afterSignIn, afterSignOut }, // '/auth', '/', the sign-in page (when Bridge names no sign-out page)
  returnToParam,          // 'redirectUri'
  locale, messages,       // the language, and your own wording
  tokenOrigins,           // other origins your API runs on, for bridgeFetch
  live,                   // true
  storage,                // 'local' (default) or 'memory': see below
  hints, hintsTimeoutMs,  // values flag rules may read: fixed, or ({ workspace }) => hints, sent with the first flag load (2000 ms)
  flags: { billingManage, teamManage, appActive, auditRead }, // the flags Bridge's own screens gate on
  billing: { base, paywall, upgradeDialog, back },            // '/subscription', its plan page, true, '/'
  handoff,                // off; see Hand-off mode
  linkAddress,            // which email-links address Bridge's emails use, when the app has several
  hosted,                 // off; sign in on the page Bridge hosts for the app instead
});
```

`auth.base` and `billing.base` must match where you put `BridgeAuthRoutes` and `BridgeBillingRoutes` in your routes.

## Keeping the session out of the browser's storage

By default the session is kept in `localStorage`, so a reload and a new tab stay signed in. With `storage: 'memory'`, the session and the visitor id stay in the page's memory and are never written to `localStorage` or `sessionStorage`. A reload signs in again. A new tab is signed in by another open tab of the app, passed in memory only; with no other tab open, it signs in again.

```ts
provideBridge({ issuer: environment.bridgeIssuer, storage: 'memory' });
```

A sign-up's email link opens in a new tab, which finishes the sign-up and signs in right there, in either storage mode: the sign-up's PKCE verifier is the one thing memory mode keeps in `localStorage`, for the link's 15 minutes at most, and it is removed once used. The tab that started the sign-up is told: with `localStorage` it goes on signed in too; in memory mode it says the person is signed in in the other tab. Opened in another browser or on another device, the link says it works only in the browser where the sign-up started, offers to sign up again there, and stays usable in the right browser.

## Hosted mode

To sign people in on the page Bridge hosts for your app instead of your own forms, add `hosted: {}`. `/auth/sign-in` then sends people to Bridge's page, and `/auth/callback` finishes the sign-in when they come back. `hosted.redirectUri` must be one of the app's registered sign-in returns (default: `<your origin>/auth/callback`).
