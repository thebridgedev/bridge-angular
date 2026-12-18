# Changelog

## [Unreleased]

Caught up with lead version `@nebulr-group/bridge-svelte` 1.0.0-alpha.45 plus its sign-in mismatch message (TBP-1354, bridge-svelte#133, unreleased). Needs `@nebulr-group/bridge-auth-core`'s next alpha (`signInMismatch`, auth-core#82).

### Added

- **A clear message when the app's sign-in setting and the code disagree (TBP-1354), as in bridge-svelte.** Every mode logs one console warning per page load when the app's "Users sign in" setting and the code disagree. **The hosted page is off** while the app is set to sign people in there (whatever the code says): the sign-in pages that would hand over to it show, in development, "This app is set to sign people in on Bridge's hosted page, but that page is off for it, and this project shows the sign-in pages in the app. Change Your app → Users sign in → In your app." In production they show only "Sign-in isn't set up yet.", since that hand-over cannot work. **The code passes `hosted`** while the app is set to sign people in on its own pages: in development the sign-in page shows "This app is set to sign people in on your own pages, but this project sends them to Bridge's hosted page. Change Your app → Users sign in → On Bridge's pages, or remove `hosted` from the code." In production nothing changes: the page hands over to Bridge's hosted page exactly as before, and only the console warning says so. Development is Angular's `isDevMode()`; Bridge's options carry no app mode. Nobody is sent to another page than before; unknown (an older Bridge, an app from before the setting) stays as before. With `hosted` in the code, the sign-in page reads the options before it hands over, in every mode, because a hosted page that is off can only be known from them (in server session mode it used to hand over at once; the first render, on the server too, is the waiting spinner). The sign-up page follows the same rule where it hands over too (server session mode with `hosted`). New message keys `login.notSetUp`, `login.mismatch.hostedPageOff`, `login.mismatch.codeUsesHosted`, in all twelve languages.

## [1.0.0-alpha.2] - 2026-12-11

On `@nebulr-group/bridge-auth-core` 1.0.0-alpha.37 (was 1.0.0-alpha.35): the server sign-in session (TBP-1320). Caught up with `@nebulr-group/bridge-svelte`'s server sign-in session (TBP-1318).

### Added

- **Pages rendered on the server know who is signed in: the server sign-in session (TBP-1319).** `@nebulr-group/bridge-angular/server` has `bridgeSession(options)`, an Express middleware that goes before Angular's handler in `server.ts`. It answers the session routes under `/auth/session` (`start`, `callback`, `token`, `workspace`, `sign-out`), opens the session on every request (renewing the access token, checking it against the revocation list, writing the two HttpOnly cookies, also on a redirect), puts the access token on the request as an ordinary bearer, and gives Angular who is signed in through the request context: `angularApp.handle(req, { bridge: res.locals.bridge })`. Its options are auth-core's server options; the issuer, the app key and the session secret default to `BRIDGE_ISSUER`, `BRIDGE_APP_KEY` and `BRIDGE_SESSION_SECRET`. A write known only by the cookies from another origin is refused `403 cross-site`.
- While a page renders on the server, the route rules run there (`locked`: a signed-out visitor to a protected page gets a `302` to `/auth/sign-in` before any HTML, a forbidden page a `403`), `featureFlag` rules read the caller's flags on the server, and the render's `HttpClient` calls to the app's own origin carry the session's bearer (never to another origin, never over an `Authorization` the call has). The page gets who is signed in through `TransferState`, never a token.
- `provideBridge({ serverSession })`: the page takes 5-minute access tokens from the app's server (`true`, or the server's `session.base`). On by default after a page rendered on the server with the session. In session mode the sign-in and sign-up pages start each sign-in on the server (one start per view of the page) and sign in on its request with the app's own forms, or on Bridge's hosted page when the app's setting at Bridge or the `hosted` option says so. "Sign in with your phone" is not offered there.
- `bridgeSession` polls the app's revocation list (auth-core's `revocationUpdates: 'polling'`, every 5 seconds: an ended session or a removed member is refused within about 10 seconds). Pass `revocationUpdates: 'live'` to choose otherwise.

### Known limits

- **Live revocation notices are off on Angular SSR** until auth-core is fixed (TBP-1325). Angular's server rendering replaces the global `Event` with its own, and Node's WebSocket then fails when auth-core's live notices open in the same process (logged as an `uncaughtException`). `bridgeSession` therefore polls by default; revocation still applies within about 10 seconds. Any other auth-core server in the same process (`createBridgeServer` for the app's own API routes) needs `revocationUpdates: 'polling'` too.
- **The bearer on the server render's `HttpClient` calls uses an internal Angular hook** (`withInterceptors(...).ɵproviders`, added by `provideBridge`, so the app adds nothing); to be replaced (TBP-1325).
- **A hydrated SSR app's first bundle is about 494 kB** (Angular 21, `ng new --ssr` with `provideBridge`), against Angular's default 500 kB budget. A browser-only app's is about 464 kB.
- **Embedded sign-in for an app that turned Bridge's hosted page off needs TBP-1315** (Bridge's support for the app's own forms on the server's sign-in request). Until then such an app chooses the hosted page.
- **An app that uses `/server` needs `BRIDGE_SESSION_SECRET`** (or `session: { secret }`): without it `bridgeSession` refuses to start.

### Changed

- **An app that renders pages on the server now needs the server sign-in session (Q5).** Session mode is the default once `@nebulr-group/bridge-angular/server` is used. A page rendered on the server (`RenderMode.Server`) without `bridgeSession()` and the request context now fails with a message that says what to add (before, the package did nothing on the server and the browser's first navigation ran the route guard). Prerendered and client-rendered routes (`RenderMode.Prerender`, `RenderMode.Client`) are unchanged. Without `BRIDGE_SESSION_SECRET` (and without the app key) `bridgeSession()` refuses to start, never while `ng build` loads `server.ts`. The secret is the app's own (at least 32 characters, separate from the app key, a list to rotate it). Register `https://<your app>/auth/session/callback` as a sign-in return.

## [1.0.0-alpha.1] - 2026-12-11

The first Angular package of the 1.0 line (TBP-1191), and its first 1.0 release: 1.0.0-alpha.0 was tagged but never published (the repository had no publish workflow for the 1.0 line). Caught up with `@nebulr-group/bridge-svelte` 1.0.0-alpha.43. On `@nebulr-group/bridge-auth-core` 1.0.0-alpha.35 (pinned exactly; its change from alpha.34 is server-side only).

The Angular-only names (`provideBridge`, the `bridge-<name>` elements, `BridgeSignal`, the route `data` options) are names proposed, may change before beta.

### Added

- **`provideBridge(config)`**: the client, the route rules (`rules` with `match`, `public`, `featureFlag`, `redirectTo`) run on every navigation and again when the session or the flags change, the email links, and the screens' copy loaded before the app shows. bridge-svelte's `bridgeBootstrap(config)` in the root layout.
- **`<bridge-bootstrap>`** (`BridgeBootstrap`): the upgrade dialog, the "confirm it is you" dialog, the notices and the workspace deletion notice, as bridge-svelte's `<BridgeBootstrap>`.
- **`BridgeAuthRoutes` and `BridgeBillingRoutes`** as Angular `Routes`: `{ path: 'auth', children: BridgeAuthRoutes }`. The pages load on first visit, in a chunk of their own; their options go in the route's `data`.
- Every bridge-svelte component, standalone, with its markup, classes and `styles.css`: the class has the svelte name and the element is `bridge-<name>`. Inputs have the svelte prop names; callbacks are inputs; snippets are `<ng-template>`s; two-way props are models.
- The stores (`session`, `user`, `me`, `flags`, `workspace`, …) are Angular signals that also keep `subscribe`. `useFlag`, `flag`, `requireFlag` (a `CanActivateFn`), `useQuota`, `bridgeFetch`, `getBridge`.
- The 12 languages of bridge-svelte, each loaded when needed.
- **Entries:** the main entry has the setup and what an app shows on every page (`FeatureFlag`, `SignOutButton`, `ProfileName`, `ProfileMenu`, `LiveStatusBadge`, `Entitled`, `QuotaGate`, `QuotaBanner`, `BillingNotice`, `<bridge-bootstrap>`, the routes). The pages and their parts are in `@nebulr-group/bridge-angular/auth`, `/profile` (with `RecheckDialog`), `/billing` (with `UpgradeDialog`) and `/team`, with bridge-svelte's names. Angular's build keeps everything an entry exports in the app's first bundle, so this keeps a new app at about 475 kB, under the CLI's 500 kB budget.
- **The stylesheet** (bridge-svelte's `styles.css`, minified) is added by `provideBridge` before the first render, loaded after the first bundle; no `angular.json` entry. `styles: false` leaves it out (headless). `styles.css` is still in the package.
- `Bridge-Client: bridge-angular/<version>` on every request that carries a credential (through auth-core's `packages`).

### Release

- Published by `.github/workflows/publish-pipeline.yml` from a version tag, from `bridge-angular/dist`, with npm's trusted publishing and provenance, under the version's prerelease id (`alpha`); never `latest` or `legacy-alpha`. It publishes only after Angular 21 and 22 (the app from the packed package) and the unit tests pass.

### Not in this package

- No server side (bridge-svelte's `/server` entry): use a backend package. (Since the Unreleased version: `@nebulr-group/bridge-angular/server`, the server sign-in session.)
- `frame` and `heading` of `BridgeAuthRoutes` and `BridgeBillingRoutes`: a route cannot take a template. To own a page, put your own route for it before Bridge's.
