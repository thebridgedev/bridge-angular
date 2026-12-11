# Changelog

## [Unreleased]

## [1.0.0-alpha.0] - 2026-12-11

The first Angular package of the 1.0 line (TBP-1191). Caught up with `@nebulr-group/bridge-svelte` 1.0.0-alpha.43. On `@nebulr-group/bridge-auth-core` 1.0.0-alpha.35 (pinned exactly; its change from alpha.34 is server-side only).

The Angular-only names (`provideBridge`, the `bridge-<name>` elements, `BridgeSignal`, the route `data` options) are names proposed, may change before beta.

### Added

- **`provideBridge(config)`**: the client, the route rules (`rules` with `match`, `public`, `featureFlag`, `redirectTo`) run on every navigation and again when the session or the flags change, the email links, and the screens' copy loaded before the app shows. bridge-svelte's `bridgeBootstrap(config)` in the root layout.
- **`<bridge-bootstrap>`** (`BridgeBootstrap`): the upgrade dialog, the "confirm it is you" dialog, the notices and the workspace deletion notice, as bridge-svelte's `<BridgeBootstrap>`.
- **`BridgeAuthRoutes` and `BridgeBillingRoutes`** as Angular `Routes`: `{ path: 'auth', children: BridgeAuthRoutes }`. The pages load on first visit, in a chunk of their own; their options go in the route's `data`.
- Every bridge-svelte component, standalone, with its markup, classes and `styles.css`: the class has the svelte name and the element is `bridge-<name>`. Inputs have the svelte prop names; callbacks are inputs; snippets are `<ng-template>`s; two-way props are models.
- The stores (`session`, `user`, `me`, `flags`, `workspace`, …) are Angular signals that also keep `subscribe`. `useFlag`, `flag`, `requireFlag` (a `CanActivateFn`), `useQuota`, `bridgeFetch`, `getBridge`.
- The 12 languages of bridge-svelte, each loaded when needed.
- `Bridge-Client: bridge-angular/<version>` on every request that carries a credential (through auth-core's `packages`).

### Not in this package

- No server side (bridge-svelte's `/server` entry): use a backend package.
- `frame` and `heading` of `BridgeAuthRoutes` and `BridgeBillingRoutes`: a route cannot take a template. To own a page, put your own route for it before Bridge's.
