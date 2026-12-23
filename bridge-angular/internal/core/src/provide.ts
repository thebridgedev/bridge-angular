/**
 * `provideBridge(config)`: the app's setup, in `app.config.ts`. What bridge-svelte's `bridgeBootstrap` does in the root
 * layout's load, it does for the Angular router: it makes the page's Bridge client (in the browser only), sends email
 * links to their pages, and guards every navigation by the `rules`.
 *
 * ```ts
 * // app.config.ts
 * export const appConfig: ApplicationConfig = {
 *   providers: [
 *     provideRouter(routes),
 *     provideBridge({ issuer: environment.bridgeIssuer, rules: [{ match: '/', public: true }] }),
 *   ],
 * };
 * ```
 *
 * The rules guard every route the app has, with no guard to add: the app's routes are placed under one route that runs
 * the guard on every navigation, and again when the session or the flags change (a sign-out in another tab, a workspace
 * switch, a flag turned off).
 */
import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { withInterceptors, type HttpInterceptorFn } from '@angular/common/http';
import { CSP_NONCE, DestroyRef, InjectionToken, PLATFORM_ID, REQUEST, REQUEST_CONTEXT, RESPONSE_INIT, TransferState, inject, makeEnvironmentProviders, provideAppInitializer, type EnvironmentProviders, type Provider } from '@angular/core';
import { NavigationCancel, NavigationEnd, NavigationError, NavigationSkipped, NavigationStart, Router, type CanActivateFn, type Route, type Routes, type UrlTree } from '@angular/router';
import { readEmailLink, readReturnTo, withReturnTo, type Bridge } from '@nebulr-group/bridge-auth-core';
import { signInPageHeld as leakOfferHeld } from './sign-in-hold.js';
import { get } from './store.js';
import { peekConfig, startClient, setNavigate } from './client.js';
import { resolveConfig, type BridgeConfig, type ResolvedConfig } from './config.js';
import { fallBackFromBrowserFont } from './font.js';
import { decide, findRule, normalizePath, opensForEveryone, signInPageHeld, type GuardDecision } from './guard.js';
import { loadAppCopy } from './i18n.js';
import { cancelRecheck } from './recheck.js';
import { authPageAt, pageForLink } from './routes.js';
import { isOwnOrigin, NO_SERVER_SESSION, requestBridgeOf, SERVER_PART, TRANSFERRED_SESSION, transferredOf, type ServerFlagReader } from './server-session.js';
import { seedSession } from './stores.js';

/** The settings given to provideBridge(), for the guard while the page renders on the server (one app per request there). */
const GIVEN_CONFIG = new InjectionToken<BridgeConfig>('bridge-config');

const NO_FLAGS: ServerFlagReader = { enabled: () => false };

/**
 * Decides a page while it renders on the server (TBP-1319), by the same rules and code as the browser's guard, from the
 * session the server's middleware opened: a signed-out visitor never gets a protected page's HTML. A page whose rule
 * names a flag reads the caller's flags on the server. The paywall stays with the browser, which reads the workspace's
 * billing facts before it sends anyone there. Without the server's session (a build's prerendering) the page renders
 * as before and the browser decides.
 */
async function serverGuard(url: string): Promise<boolean | UrlTree> {
	const bridge = requestBridgeOf(inject(REQUEST_CONTEXT, { optional: true }));
	if (bridge === null) return true;
	const router = inject(Router);
	const responseInit = inject(RESPONSE_INIT, { optional: true });
	const config = resolveConfig(inject(GIVEN_CONFIG, { optional: true }) ?? {}, undefined);
	const part = bridge[SERVER_PART];
	const at = new URL(url, part?.origin ?? 'http://localhost');
	const path = normalizePath(at.pathname);
	if (opensForEveryone(config, at.pathname)) return true;
	if (config.authBase !== '' && path === config.authBase) return router.parseUrl(`${config.authBase}/sign-in${at.search}`);
	const needsFlags = authPageAt(path, config.authBase) === null && findRule(path, config.rules)?.featureFlag !== undefined;
	const flags = needsFlags && part !== undefined ? await part.flags() : NO_FLAGS;
	const decision = decide(config, {
		path: at.pathname,
		target: `${path}${at.search}`,
		session: bridge.session,
		flags,
		returnTo: readReturnTo(at, config.returnToParam),
		locked: true,
	});
	switch (decision.type) {
		case 'sign-in':
		case 'redirect':
			return router.parseUrl(decision.to);
		case 'forbidden':
			if (responseInit !== null) responseInit.status = 403;
			return false;
		case 'allow':
			return true;
	}
}

/**
 * While the page renders on the server, calls to the app's own origin carry the session's bearer, so the app's API
 * (bridge-express, bridge-nestjs) answers for the person. Never to another origin, never in the browser (there the
 * cookies go with the app's own calls, and the middleware turns them into the bearer), never over a bearer the call has.
 */
const serverBearer: HttpInterceptorFn = (request, next) => {
	if (isPlatformBrowser(inject(PLATFORM_ID))) return next(request);
	const part = requestBridgeOf(inject(REQUEST_CONTEXT, { optional: true }))?.[SERVER_PART];
	if (part === undefined || part.authorization === null || request.headers.has('authorization') || !isOwnOrigin(request.url, part.origin)) return next(request);
	return next(request.clone({ setHeaders: { authorization: part.authorization } }));
};

/** The interceptor as `provideHttpClient(withInterceptors([...]))` adds it, so the app adds nothing. */
const SERVER_BEARER_PROVIDERS: Provider[] = [...((withInterceptors([serverBearer]) as unknown as { ɵproviders: Provider[] }).ɵproviders ?? [])];

/** How long a navigation waits for Bridge before deciding as if nobody were signed in. */
const READY_WAIT_MS = 8000;

function within<T>(promise: Promise<T>, ms: number): Promise<T | undefined> {
	return new Promise((resolve) => {
		const timer = setTimeout(() => resolve(undefined), ms);
		promise.then(
			(value) => {
				clearTimeout(timer);
				resolve(value);
			},
			() => {
				clearTimeout(timer);
				resolve(undefined);
			},
		);
	});
}

/**
 * Whether the paywall's reason holds now: the workspace has no plan. The app's active flag is off for that, and also for
 * a workspace that is locked for payment, and a flag result can lag Bridge's billing by a moment after the lock is
 * lifted or a plan is chosen, so the flag alone does not send the page away. Bridge's billing facts are read now,
 * not taken from what is held; only "needs a plan" goes to the paywall. When they cannot be read, the flag decides.
 */
async function needsPlanNow(client: Bridge): Promise<boolean> {
	if (client.isLocked()) return false;
	const facts = await within(client.billing.gate(), READY_WAIT_MS);
	return facts === undefined ? true : facts.access === 'needs_plan';
}

/**
 * The decision for a visitor Bridge could not tell us about: signed out, with no flag results. What the guard falls back
 * to when the startup work fails in a way nothing else caught, so a sign-in problem never breaks a page.
 */
function signedOutDecision(config: ResolvedConfig, url: URL): GuardDecision {
	return decide(config, {
		path: url.pathname,
		target: `${normalizePath(url.pathname)}${url.search}`,
		session: { status: 'signed-out', reason: 'never-signed-in' },
		flags: { enabled: () => false },
		returnTo: readReturnTo(url, config.returnToParam),
	});
}

async function guard(client: Bridge, config: ResolvedConfig, url: URL): Promise<GuardDecision> {
	// A page open to everyone shows at once: the client starts in the background, and nothing waits for it.
	if (opensForEveryone(config, url.pathname)) return { type: 'allow' };
	await within(client.ready, READY_WAIT_MS);
	const flagsNeeded = authPageAt(normalizePath(url.pathname), config.authBase) === null;
	if (flagsNeeded && get(client.flags.status) !== 'ready') await within(client.flags.load(), READY_WAIT_MS);
	const input = {
		path: url.pathname,
		target: `${normalizePath(url.pathname)}${url.search}`,
		session: client.session.get(),
		holding: signInPageHeld(),
		// Route rules read the app's hints alone: a page's own (`setHints`) never changes a route decision.
		flags: client.flags.forRoutes(),
		returnTo: readReturnTo(url, config.returnToParam),
		signInHeld: leakOfferHeld(),
	};
	const decision = decide(config, input);
	if (decision.type !== 'redirect' || decision.reason !== 'paywall') return decision;
	return (await needsPlanNow(client)) ? decision : decide(config, { ...input, locked: true });
}

/** The client and settings provideBridge() made, for the guard. */
let started: { readonly client: Bridge; readonly config: ResolvedConfig } | null = null;

/** What a navigation comes to: shown, sent on to another address, or refused. */
export type NavigationOutcome = { readonly type: 'allow' } | { readonly type: 'go'; readonly to: string } | { readonly type: 'forbidden' };

/**
 * Decides one navigation, as bridge-svelte's root layout load does: a sign-in request in the address, an email link,
 * the auth base itself, then the rules. `hash` is the page's fragment, where an email link carries its token.
 */
export async function decideNavigation(client: Bridge, config: ResolvedConfig, url: URL, hash: string): Promise<NavigationOutcome> {
	const path = normalizePath(url.pathname);

	// A sign-in request in the address is taken once, then the same page is loaded without it, so the address the
	// navigation ends on never shows it: while it is unspent, anyone holding it could sign in on it.
	if (config.signInRequests && url.searchParams.has('request')) {
		await client.request.use(url.searchParams.get('request') ?? '').catch(() => undefined);
		const clean = new URL(url);
		clean.searchParams.delete('request');
		return { type: 'go', to: `${clean.pathname}${clean.search}${clean.hash}` };
	}

	// An email link lands on the email-links address with its token in the fragment: on to its page.
	const link = readEmailLink(hash);
	if (link !== null) {
		const page = `${config.authBase}/${pageForLink(link)}`;
		if (path !== page) return { type: 'go', to: `${page}${hash}` };
	}
	if (config.authBase !== '' && path === config.authBase) return { type: 'go', to: `${config.authBase}/sign-in${url.search}` };

	// Whatever goes wrong while reading the stored sign-in, renewing it or loading flags, the visitor is treated as signed
	// out and the page decides from that: a public page shows, a page that needs sign-in sends the visitor to sign in.
	const decision = await guard(client, config, url).catch(() => signedOutDecision(config, url));
	switch (decision.type) {
		case 'sign-in':
		case 'redirect':
			return { type: 'go', to: decision.to };
		case 'forbidden':
			return { type: 'forbidden' };
		case 'allow':
			return { type: 'allow' };
	}
}

/** The guard every navigation runs: provideBridge() puts it on the route that holds the app's routes. */
const bridgeGuard: CanActivateFn = async (_route, state): Promise<boolean | UrlTree> => {
	const router = inject(Router);
	// On a server (Angular SSR): decided by the session the server's middleware opened (TBP-1319).
	if (!isPlatformBrowser(inject(PLATFORM_ID)) || typeof window === 'undefined') return serverGuard(state.url);
	if (started === null) return true;
	const { client, config } = started;
	// Bridge inherits the app's font; only a page still in the browser's default serif gets a system stack. Checked on
	// every navigation, so a stylesheet that arrives later takes it away again.
	fallBackFromBrowserFont();
	const url = new URL(state.url, window.location.origin);
	const outcome = await decideNavigation(client, config, url, url.hash !== '' ? url.hash : window.location.hash);
	return outcome.type === 'allow' ? true : outcome.type === 'forbidden' ? false : router.parseUrl(outcome.to);
};

/** The route that holds the app's routes and runs the guard on every navigation. */
const GUARDED = Symbol('bridge-guarded');

function guardedRoutes(routes: Routes): Routes {
	if (routes.length === 1 && (routes[0] as Route & { [GUARDED]?: true })[GUARDED]) return routes;
	const holder: Route & { [GUARDED]?: true } = { path: '', canActivate: [bridgeGuard], runGuardsAndResolvers: 'always', children: routes };
	holder[GUARDED] = true;
	return [holder];
}

/**
 * Runs the guard again for the page that is open: after the session or the flags change. A navigation under way is
 * left to finish first (a sign-in's own navigation would be lost to the flag results that arrive just after it).
 */
function watchSession(router: Router, client: Bridge, destroyRef: DestroyRef): void {
	let navigating = false;
	let due = false;
	const again = () => {
		if (navigating) {
			due = true;
			return;
		}
		void router.navigateByUrl(router.url, { onSameUrlNavigation: 'reload', replaceUrl: true });
	};
	const events = router.events.subscribe((event) => {
		if (event instanceof NavigationStart) navigating = true;
		else if (event instanceof NavigationEnd || event instanceof NavigationCancel || event instanceof NavigationError || event instanceof NavigationSkipped) {
			// Ended, cancelled or failed: the guard runs again now if it was asked to meanwhile.
			navigating = false;
			if (due) {
				due = false;
				again();
			}
		}
	});
	const stops: Array<() => void> = [
		client.on('signed-in', again),
		client.on('signed-out', again),
		client.on('workspace-changed', again),
		// Nobody is left to confirm it is them: the waiting action fails as cancelled.
		client.on('signed-out', cancelRecheck),
		// The workspace now asks for a second step this session did not give (TBP-1078): never a quiet sign-out, on a public
		// page too. The sign-in page says why and asks for the second step, or to set one up, then comes back here.
		client.on('signed-out', ({ reason }) => {
			const config = peekConfig();
			if (reason !== 'second-step-required' || config === null || typeof location === 'undefined') return;
			if (authPageAt(location.pathname, config.authBase) !== null) return;
			const to = withReturnTo(`${config.authBase}/sign-in`, `${location.pathname}${location.search}`, config.returnToParam);
			setTimeout(() => {
				if (authPageAt(location.pathname, config.authBase) === null) void router.navigateByUrl(to);
			});
		}),
	];
	// Flag results change in bursts (a reload after a notice); guard once they settle.
	let first = true;
	let flagTimer: ReturnType<typeof setTimeout> | null = null;
	stops.push(
		client.flags.subscribe(() => {
			if (first) {
				first = false;
				return;
			}
			if (flagTimer !== null) clearTimeout(flagTimer);
			flagTimer = setTimeout(again, 150);
		}),
	);
	destroyRef.onDestroy(() => {
		events.unsubscribe();
		for (const stop of stops) stop();
		if (flagTimer !== null) clearTimeout(flagTimer);
	});
}

/**
 * Sets up Bridge for the app: the client (in the browser), the route guard by `rules`, and the copy in the app's
 * language. The only setting most apps need is `issuer`.
 */
/**
 * Adds Bridge's stylesheet (bridge-svelte's styles.css, every rule in `@layer bridge`, so the app's own CSS wins) to the
 * page once. It is loaded here, after the app's first bundle, so it does not count against the app's initial budget and
 * the app needs no stylesheet entry. An app that also lists `@nebulr-group/bridge-angular/styles.css` gets the same rules.
 */
export async function addStyles(document: Document, nonce: string | null): Promise<void> {
	if (document.head.querySelector('style[data-bridge-styles]') !== null) return;
	const { BRIDGE_STYLES } = await import('@nebulr-group/bridge-angular/internal/styles');
	if (document.head.querySelector('style[data-bridge-styles]') !== null) return;
	const style = document.createElement('style');
	style.setAttribute('data-bridge-styles', '');
	if (nonce !== null) style.setAttribute('nonce', nonce);
	style.textContent = BRIDGE_STYLES;
	// First in the head, so the app's own stylesheets come after it.
	document.head.insertBefore(style, document.head.firstChild);
}

export function provideBridge(config: BridgeConfig = {}): EnvironmentProviders {
	return makeEnvironmentProviders([
		{ provide: GIVEN_CONFIG, useValue: config },
		...SERVER_BEARER_PROVIDERS,
		provideAppInitializer(() => {
			const router = inject(Router);
			const destroyRef = inject(DestroyRef);
			router.resetConfig(guardedRoutes(router.config));
			if (!isPlatformBrowser(inject(PLATFORM_ID))) {
				// Rendering on the server: the session the middleware opened, passed as the request context (TBP-1319). Its state
				// (never a token) goes to the browser. A real request without it is a server set up without the session (Q5).
				const bridge = requestBridgeOf(inject(REQUEST_CONTEXT, { optional: true }));
				if (bridge !== null) inject(TransferState).set(TRANSFERRED_SESSION, transferredOf(bridge));
				else if (inject(REQUEST, { optional: true }) !== null) throw new Error(NO_SERVER_SESSION);
				return;
			}
			// A page the server rendered in session mode: the page takes its tokens from the server (Q5), and until its client
			// knows, `session` says what the server said, so the first render matches the server's HTML.
			const transferred = inject(TransferState).get(TRANSFERRED_SESSION, null);
			const resolved = resolveConfig(transferred !== null && config.serverSession === undefined ? { ...config, serverSession: transferred.base } : config, undefined);
			if (transferred !== null && resolved.serverSession !== null) seedSession(transferred.session);
			// Signing out goes through the router, so no page reloads, and lands where the app chose.
			setNavigate((to) => router.navigateByUrl(to));
			const client = startClient(resolved);
			started = { client, config: resolved };
			if (transferred !== null) {
				const stopSeed = client.session.subscribe((state) => {
					if (state.status !== 'loading') seedSession(null);
				});
				destroyRef.onDestroy(stopSeed);
			}
			watchSession(router, client, destroyRef);
			destroyRef.onDestroy(() => {
				started = null;
			});
			// The screens' copy (English and the app's language) and the stylesheet arrive before the app shows: neither is in
			// the app's first bundle.
			return Promise.all([loadAppCopy(), config.styles === false ? undefined : addStyles(inject(DOCUMENT), inject(CSP_NONCE, { optional: true }))]).then(() => undefined);
		}),
	]);
}
