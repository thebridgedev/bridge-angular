import { UrlSegment, type Routes, type UrlMatcher } from '@angular/router';
import { parseAuthPage, parseBillingPage, ROUTE_PARAM } from '@nebulr-group/bridge-angular/internal/core';

/** Matches the rest of the address when `parse` knows the page; the page's path is the `bridge` parameter. */
function pagesMatcher(parse: (rest: string) => unknown): UrlMatcher {
	return (segments) => {
		const rest = segments.map((segment) => segment.path).join('/');
		if (parse(rest) === null) return null;
		return { consumed: segments, posParams: { [ROUTE_PARAM]: new UrlSegment(rest, {}) } };
	};
}

/**
 * Every sign-in page, under the app's auth base (`auth` by default):
 *
 *     { path: 'auth', children: BridgeAuthRoutes, data: { messages } }
 *
 * Serves sign-in (also at `login`), sign-up, verify-email, forgot-password, set-password, invite, workspaces, handoff,
 * magic-link, passkey-setup, email-change and email-revert, callback, profile, security, team, device and phone, as
 * bridge-svelte's `<BridgeAuthRoutes>` does. The pages load on first visit, in a chunk of their own. An unknown page
 * falls through to the app's own `**` route. To own one page, put the app's own route for it before this one.
 */
export const BridgeAuthRoutes: Routes = [
	{
		matcher: pagesMatcher(parseAuthPage),
		loadComponent: () => import('@nebulr-group/bridge-angular/internal/auth-routes').then((m) => m.BridgeAuthPage),
	},
];

/**
 * Every billing page, under the app's billing base (`subscription` by default):
 *
 *     { path: 'subscription', children: BridgeBillingRoutes, data: { invoices: false } }
 *
 * The bare base is the subscription page; also `plan` (the paywall), `success`, `error` and `invoices/<id>`, as
 * bridge-svelte's `<BridgeBillingRoutes>` does. Its options (`back`, `checkoutNotice`, `invoices`, `billingDetails`,
 * `addCard`, `appName`, `addons`, `usage`, `usageLabels`, `nextInvoice`) go in the route's `data`. The pages load on first
 * visit, in a chunk of their own.
 */
export const BridgeBillingRoutes: Routes = [
	{
		matcher: pagesMatcher(parseBillingPage),
		loadComponent: () => import('@nebulr-group/bridge-angular/internal/billing-routes').then((m) => m.BridgeBillingPage),
	},
];
