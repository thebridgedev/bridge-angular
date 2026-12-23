# Changelog

## [Unreleased]

## [1.0.0-alpha.9] - 2026-12-23

Caught up with lead `@nebulr-group/bridge-svelte` 1.0.0-alpha.53 (docs only). On `@nebulr-group/bridge-auth-core` 1.0.0-alpha.41.

### Changed

- Docs only: signed-out visitors see only flags with no rule; any rule waits for sign-in. "Marked public" flags and `--public` are gone from the docs, and the `hints` argument of `flags.forVisitor` is marked deprecated in its doc comment (Bridge ignores hints for a visitor). No behaviour change.
- Docs only: a flag's rule now reads "can be changed in the dashboard without a code change" everywhere (it said "the owner can change"). No code change.

## [1.0.0-alpha.8] - 2026-12-23

Caught up with lead `@nebulr-group/bridge-svelte` 1.0.0-alpha.52 (docs only). On `@nebulr-group/bridge-auth-core` 1.0.0-alpha.41.

### Changed

- **Docs wording: your own server checks again (TBP-1367).** Where the docs say the signed-in person's role and privileges are never a security check on the page, they used to add "the server always checks again", which read as if Bridge's server did that check for your own endpoints. They now say: your server must check again (with a flag or the server Actor's privileges). Docs and doc comments only; no code change.

## [1.0.0-alpha.7] - 2026-12-23

Caught up with lead `@nebulr-group/bridge-svelte` 1.0.0-alpha.51 (its fixes for visitors). On `@nebulr-group/bridge-auth-core` 1.0.0-alpha.41.

### Fixed

- **A visitor's hints reach the page rules on the server.** With no one signed in, `bridgeSession`'s flag read asked `flags.forRequest`, which gives a visitor nothing: the `hints` function ran, but its answer was never sent, so a page that a hint turns on for visitors (`{ match: '/beta', public: true, featureFlag: 'beta' }`) was always refused in the server render. It now reads `flags.forVisitor(hints)`: the flags marked public, with the request's hints. The feature-flags guide's beta-dashboard rule is written with `match` (it said `path`). (bridge-svelte's other fix, a visitor let through an open API route a flag gates, has no counterpart here: `bridgeSession` decides no API routes, and the page guard already read the flag for visitors.)

## [1.0.0-alpha.6] - 2026-12-23

Caught up with lead `@nebulr-group/bridge-svelte` 1.0.0-alpha.50 (hints that reach route rules, TBP-1368). On `@nebulr-group/bridge-auth-core` 1.0.0-alpha.41 (was alpha.40).

### Added

- **`provideBridge({ hints, hintsTimeoutMs })`: the hints can be a function (TBP-1368), as in bridge-svelte.** `hints: ({ workspace }) => hints | Promise<hints>`, `workspace` being `{ id }`, or null for a visitor. It is called before the first flag load, so the first route decision already has its answer (the guard waits for it), and again at every workspace switch. The old workspace's hints are dropped at once and never used for the new one. Fixed hints keep working. A function that throws or takes longer than `hintsTimeoutMs` (default 2000) gives no hints, so a flag that needs one stays off and the route stays closed, with a `[bridge]` warning once per session.
- **The server's hints: `bridgeSession({ hints, hintsTimeoutMs })` (`/server`).** `hints: (request, actor) => hints | Promise<hints>`, `actor` being the verified caller, or null for a visitor. Asked at most once per request, only when a page's flag rule is read, so provideBridge()'s guard decides the page on the server with them. Fails closed the same way, with a `[bridge]` warning once per process.

### Changed

- **Fixed `hints` now go with the first flag load.** Before, they were set once the client had started, which meant a second load.
- **`flags.setHints` is the page's layer, and never changes a route decision.** The route guard and `requireFlag` (a `CanActivateFn`) read auth-core's `flags.forRoutes()` (the results route rules read: app hints only).
- **Hint keys starting with `bridge:` are left out** of every app hint (auth-core alpha.41), with one `[bridge]` warning.

## [1.0.0-alpha.5] - 2026-12-23

Caught up with lead `@nebulr-group/bridge-svelte` 1.0.0-alpha.49 (the signed-in person's role and privileges, TBP-1367). On `@nebulr-group/bridge-auth-core` 1.0.0-alpha.40 (was alpha.39).

### Added

- **The signed-in person's role and privileges (TBP-1367), as in bridge-svelte.** The `session` signal's `workspace` is now `{ id, standing, role, privileges }`: `role` (`string | null`) and `privileges` (`readonly string[]`), read from the access token by auth-core, again at every renewal and workspace switch, and kept across a reload. With the server sign-in session, the request context's `session` and the state sent to the browser carry them too, from the verified token (a state without them reads as `null` and `[]`). They are for display and the app's own choices: every gate is best made a feature flag, and on the page they are never a security check, because the server always checks again. They change at the next token renewal (minutes), not at once. The `workspace` signal is unchanged (its `role` still comes from the person's list of workspaces). Additive: nothing existing changes.

## [1.0.0-alpha.4] - 2026-12-21

Caught up with lead `@nebulr-group/bridge-svelte` 1.0.0-alpha.47. On `@nebulr-group/bridge-auth-core` 1.0.0-alpha.39 (was alpha.38): the server sign-in session's clear answer when Bridge refuses a sign-in (TBP-1355, TBP-1360).

### Fixed

- **A sign-in that Bridge refuses says why (TBP-1355), as in bridge-svelte.** With the server sign-in session (`bridgeSession({ session })` in `server.ts`), when Bridge refuses the sign-in request, for example because `https://<your app>/auth/session/callback` is not registered as a sign-in return, `/auth/session/start` now answers 500 `misconfigured` with Bridge's reason and what to fix ("Bridge refused… register <callback>"), and says so in the server log, instead of 503 "Bridge cannot be reached". From auth-core 1.0.0-alpha.39; no change in this package's code.
- **The README's server rendering builds in an app made by `ng new --ssr` (TBP-1341).** Two steps were wrong or missing, both found by making the test app with the Angular CLI's own starter: `ng new --ssr` prerenders every page (`RenderMode.Prerender` for `'**'`), and its build failed on Bridge's pages with "The route 'auth/**' is set for prerendering but has a defined matcher"; the README and the server guide now say to render the pages on the server (`{ path: '**', renderMode: RenderMode.Server }` in `src/app/app.routes.server.ts`), and the guide no longer says `ng new --ssr` does that already. And the README's `server.ts` line `res.locals.bridge` failed the starter's type check (`noPropertyAccessFromIndexSignature`: "Property 'bridge' comes from an index signature"); the README, the server guide and the message a page rendered without `bridgeSession` shows now say `res.locals['bridge']`. No change in what the package does. The packed-package test now makes its apps with `ng new --defaults` and `ng new --defaults --ssr` on Angular 21 and 22, on every pull request, before every publish and nightly.

## [1.0.0-alpha.3] - 2026-12-18

Caught up with lead version `@nebulr-group/bridge-svelte` 1.0.0-alpha.45 plus its sign-in mismatch message (TBP-1354, bridge-svelte#133, unreleased). On `@nebulr-group/bridge-auth-core` 1.0.0-alpha.38 (was 1.0.0-alpha.37): `signInMismatch` (TBP-1354).

### Added

- **A clear message when the app's sign-in setting and the code disagree (TBP-1354), as in bridge-svelte.** Every mode logs one console warning per page load when the app's "Users sign in" setting and the code disagree. **The hosted page is off** while the app is set to sign people in there (whatever the code says): the sign-in pages that would hand over to it show, in development, "This app is set to sign people in on Bridge's hosted page, but that page is off for it. Change Your app → Users sign in → In your app." In production they show only "Sign-in isn't set up yet.", since that hand-over cannot work. **The code passes `hosted`** while the app is set to sign people in on its own pages: in development the sign-in page shows "This app is set to sign people in on your own pages, but this project sends them to Bridge's hosted page. Change Your app → Users sign in → On Bridge's pages, or remove `hosted` from the code." In production nothing changes: the page hands over to Bridge's hosted page exactly as before, and only the console warning says so. Development is Angular's `isDevMode()`; Bridge's options carry no app mode. Nobody is sent to another page than before; unknown (an older Bridge, an app from before the setting) stays as before. With `hosted` in the code, the sign-in page reads the options before it hands over, in every mode, because a hosted page that is off can only be known from them (in server session mode it used to hand over at once; the first render, on the server too, is the waiting spinner). The sign-up page follows the same rule where it hands over too (server session mode with `hosted`). New message keys `login.notSetUp`, `login.mismatch.hostedPageOff`, `login.mismatch.codeUsesHosted`, in all twelve languages.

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
