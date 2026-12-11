/**
 * What the server entry shares with the app's side (internal/core/src/server-session.ts), kept here so the server entry
 * loads nothing of the browser package: importing it would load auth-core's browser entry into server.ts's bundle as
 * well as the app's, and auth-core would count two copies in one process. server/src/shared.test.ts keeps them equal.
 */

/** This package's version, as its package.json says: what the server tells Bridge it is (Bridge-Client). */
export const VERSION = '1.0.0-alpha.2';

/** Where the server-only part of the request's session sits on `res.locals.bridge` (the same key as the app's side). */
export const SERVER_PART: unique symbol = Symbol.for('@nebulr-group/bridge-angular/server-session') as never;

/**
 * Whether Angular's build is loading the server (to find its routes, or to prerender): the CLI loads the server's code
 * from memory under `.angular/prerender-root/`, so this module's own address says so. A running server never is.
 */
export function buildingAt(url: string): boolean {
	return /[/\\]\.angular[/\\]prerender-root[/\\]/.test(decodeURIComponent(url));
}
