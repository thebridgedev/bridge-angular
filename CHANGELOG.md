# Changelog

## [Unreleased]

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

- No server side (bridge-svelte's `/server` entry): use a backend package.
- `frame` and `heading` of `BridgeAuthRoutes` and `BridgeBillingRoutes`: a route cannot take a template. To own a page, put your own route for it before Bridge's.
