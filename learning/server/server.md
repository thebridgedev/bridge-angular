# Your server

`@nebulr-group/bridge-angular` runs in the browser. With Angular SSR, its server entry `@nebulr-group/bridge-angular/server` runs the server sign-in session for the pages your server renders. To check the token each call to your API carries, read flag results for the caller and count usage against plan limits, use a backend package:

- **`@nebulr-group/bridge-nestjs`**, for a NestJS API;
- **auth-core's `createBridgeServer`** (`@nebulr-group/bridge-auth-core`), for any other Node server.

Both need your app's key and refuse to start without it. Make one with `bridge key create --name <name>` (its secret is shown once) and keep it in the server's secrets, never in an `environment.ts` file of the Angular app: that file ends up in the browser.

In the browser, call your API with `bridgeFetch`, which adds the person's token (see [Billing](../billing/billing.md#plan-limits)). An API on another host goes in `tokenOrigins`.

## Pages rendered on the server: the sign-in session

An app made with `ng new --ssr` prerenders every page (`RenderMode.Prerender` for `'**'` in `src/app/app.routes.server.ts`). Bridge's pages cannot be prerendered (the build fails on `BridgeAuthRoutes`), and a prerendered page knows nobody, so render the pages on the server: `{ path: '**', renderMode: RenderMode.Server }` (keep `RenderMode.Prerender` for your own public pages you list before it, or use `RenderMode.Client`). An app that renders pages on the server runs the **server sign-in session** (TBP-1319): the server signs the person in itself and keeps the session in two cookies the page cannot read, so the page rendered on the server, and the very first page after sign-in, know who is signed in. **An app that renders pages on the server needs a session secret**: without one, `bridgeSession` refuses to start, and a page rendered on the server without `bridgeSession` says how to fix it. Prerendered and client-rendered routes of your own (`RenderMode.Prerender`, `RenderMode.Client`) need nothing.

The session secret is your app's own, separate from the app key: at least 32 characters (32 random bytes, base64, is a good one), kept in the server's secrets. It seals the cookies; changing the app key signs nobody out. Pass a list to rotate it (`session: { secret: [newOne, oldOne] }`): the first seals, every one opens, so put a new one first and drop the old one after 30 days.

```ts
// src/app/app.routes.server.ts
import { RenderMode, type ServerRoute } from '@angular/ssr';

export const serverRoutes: ServerRoute[] = [{ path: '**', renderMode: RenderMode.Server }];
```

```ts
// src/server.ts
import { AngularNodeAppEngine, createNodeRequestHandler, isMainModule, writeResponseToNodeResponse } from '@angular/ssr/node';
import { bridgeSession } from '@nebulr-group/bridge-angular/server';
import express from 'express';
import { join } from 'node:path';

const app = express();
const angularApp = new AngularNodeAppEngine();

app.use(express.static(join(import.meta.dirname, '../browser'), { maxAge: '1y', index: false, redirect: false }));

// The issuer, the app key and the session secret: BRIDGE_ISSUER, BRIDGE_APP_KEY and BRIDGE_SESSION_SECRET from the
// server's environment, or pass them: bridgeSession({ issuer, appKey, session: { secret: [secret] } }).
app.use(bridgeSession());

app.use((req, res, next) => {
  angularApp
    .handle(req, { bridge: res.locals['bridge'] }) // who is signed in, for the render
    .then((response) => (response ? writeResponseToNodeResponse(response, res) : next()))
    .catch(next);
});

if (isMainModule(import.meta.url)) app.listen(Number(process.env['PORT'] ?? 4000));

export const reqHandler = createNodeRequestHandler(app);
```

`provideBridge` in `app.config.ts` stays as it is. Register `https://<your app>/auth/session/callback` as a sign-in return of your app (on `http://localhost` any port works for an app in Development mode). Angular refuses to render for a host it does not know: list yours in `angular.json` (`security.allowedHosts`).

What `bridgeSession` does then, on every request:

- It answers the session routes under `/auth/session` (`start`, `callback`, `token`, `workspace`, `sign-out`). Your sign-in pages (`BridgeAuthRoutes`) start each sign-in there, once per view of the page, and sign in on the server's request: with your app's own forms, or on Bridge's hosted page when your app's setting at Bridge (or the `hosted` option) says so. The page never holds a refresh token and never trades a code. An app that turned Bridge's hosted page off needs Bridge's support for its own forms on the server's request (TBP-1315); until then it chooses the hosted page.
- It opens the session: renews the access token when it has less than a minute left (the refresh token is replaced each time), checks it like any bearer (signature, expiry, your revocation list) and writes the cookies on the response, a redirect too. A session ended anywhere, or a member removed, is refused within about 10 seconds and its cookies are cleared: `bridgeSession` polls your app's revocation list every 5 seconds (`revocationUpdates: 'polling'`; live notices are off beside Angular's server rendering until TBP-1325). An auth-core server of your own in the same process (`createBridgeServer` for your API routes) needs `revocationUpdates: 'polling'` as well.
- It puts the access token on the request as an ordinary bearer (`req.headers.authorization`), so your own API routes on the same server check it as any bearer. A request that brings its own `Authorization` or `x-api-key` is checked as before: its credential wins over the cookies.
- It refuses a write that is known only by the cookies (`POST`, `PUT`, `PATCH`, `DELETE` without `Authorization` or `x-api-key`) unless it comes from your own origin: `403 cross-site`.

While a page renders on the server:

- The route rules run there, as in the browser (the same `rules`, `defaultAccess` and first-match order): a signed-out visitor to a protected page gets a `302` to `/auth/sign-in` with the page to come back to, before any HTML. A rule with a `featureFlag` reads the caller's flags on the server; a page whose flag is off goes to its rule's `redirectTo`, or gets a `403`.
- `HttpClient` calls to your app's own origin carry the person's token, so your API answers for them. Calls to another origin never do, and a call with its own `Authorization` keeps it.
- Who is signed in is in the request context: `inject(REQUEST_CONTEXT)` gives `{ bridge: { session } }`, with `session` read from the verified token: `{ status: 'signed-in', user: { id, email, emailVerified }, workspace: { id, standing, role, privileges } }`, or `{ status: 'signed-out', reason }` (`never-signed-in`, or `session-ended` when the cookies were refused). The `session` signal is the same once the page runs in the browser. `role` and `privileges` are the person's, from the verified token: for display and your own choices (feature flags stay the recommended gate), never a security check on the page, since your server must check again (with a flag or the server Actor's privileges), and they change at the next token renewal (minutes), not at once.
- The page gets who is signed in through `TransferState`, never a token: a token is never part of rendered output.

```ts
// a component that shows who is signed in, on the server and in the browser
import { Component, computed, inject, REQUEST_CONTEXT } from '@angular/core';
import { session, type SessionState } from '@nebulr-group/bridge-angular';

@Component({ selector: 'app-who', template: `{{ email() }}` })
export class Who {
  private readonly fromServer = (inject(REQUEST_CONTEXT, { optional: true }) as { bridge?: { session: SessionState } } | null)?.bridge?.session;
  protected readonly email = computed(() => {
    const state = this.fromServer ?? session();
    return state.status === 'signed-in' ? state.user.email : null;
  });
}
```

In the browser, `provideBridge` sees the session state the server sent and switches the page's client to server session mode on its own (`serverSession`, which you can also set: `true`, or the path of your server's `session.base`). The page takes 5-minute access tokens from `/auth/session/token` for Bridge's components and Live, keeps nothing in `localStorage`, and signs out through the server. "Sign in with your phone" is not offered in session mode.

On `http://localhost` the cookies are `bridge-rt-<h>` and `bridge-at-<h>` without `Secure`; anywhere else they are `__Host-bridge-rt-<h>` and `__Host-bridge-at-<h>`, and plain `http` refuses to start a session. Behind a proxy that hides your public address, pass `bridgeSession({ session: { origin: 'https://app.example.com' } })`. To put the session routes elsewhere, pass `session: { base: '/auth/session' }` with the path you want: the page follows it.
