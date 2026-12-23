/**
 * The server sign-in session (TBP-1319), the parts the Angular app shares with `@nebulr-group/bridge-angular/server`.
 *
 * The server entry's Express middleware (`bridgeSession`) opens the session for every request and puts what it found on
 * `res.locals.bridge`; the app's `server.ts` passes that to Angular as the request context
 * (`angularApp.handle(req, { bridge: res.locals.bridge })`). The app then reads it here, while it renders on the server:
 * the guard decides the page by the rules, the HTTP interceptor puts the session's bearer on calls to the app's own
 * origin, and the session state (never a token) goes to the browser in TransferState.
 */
import { makeStateKey, type StateKey } from '@angular/core';
import { BridgeError, type Bridge, type SessionState } from '@nebulr-group/bridge-auth-core';

/** Where the server-only parts of the request's session sit on `res.locals.bridge`: never sent to the browser. */
export const SERVER_PART: unique symbol = Symbol.for('@nebulr-group/bridge-angular/server-session') as never;

/** What a flag rule on the server reads: the caller's flag results. */
export interface ServerFlagReader {
	enabled(key: string): boolean;
}

/** The server-only part of one request's session. */
export interface ServerPart {
	/** `Bearer <access token>` for the server render's calls to the app's own origin; null without a signed-in session. */
	readonly authorization: string | null;
	/** The app's public origin (`session.origin`, or the request's own). */
	readonly origin: string;
	/** Where the session routes are (`session.base`): the browser takes its tokens there. */
	readonly base: string;
	/** The caller's flag results, read once when a page's rule names a flag. */
	readonly flags: () => Promise<ServerFlagReader>;
}

/** `res.locals.bridge`, as the middleware writes it and the app passes it on in the request context. */
export interface RequestBridge {
	/** Who is signed in, read from the verified token (never a token). */
	readonly session: SessionState;
	readonly [SERVER_PART]?: ServerPart;
}

/** What the browser gets in TransferState: the session state and where the session routes are. Never a token. */
export interface TransferredSession {
	readonly session: SessionState;
	readonly base: string;
}

export const TRANSFERRED_SESSION: StateKey<TransferredSession> = makeStateKey<TransferredSession>('bridge-session');

/** The request's session from Angular's request context (`{ bridge: res.locals.bridge }`), or null when none was passed. */
export function requestBridgeOf(context: unknown): RequestBridge | null {
	const bridge = (context as { bridge?: unknown } | null | undefined)?.bridge as RequestBridge | undefined;
	if (bridge === null || typeof bridge !== 'object') return null;
	const session = bridge.session as SessionState | undefined;
	return session !== null && typeof session === 'object' && typeof session.status === 'string' ? bridge : null;
}

/** Only what the browser may see: the session state (user id, email, workspace) and the routes' base. */
export function transferredOf(bridge: RequestBridge): TransferredSession {
	const part = bridge[SERVER_PART];
	return { session: copyState(bridge.session), base: part?.base ?? '/auth/session' };
}

/** A copy of the state with only its known fields, so nothing else on the object reaches the page. */
function copyState(state: SessionState): SessionState {
	if (state.status === 'signed-in') {
		return {
			status: 'signed-in',
			user: { id: state.user.id, email: state.user.email, emailVerified: state.user.emailVerified },
			workspace: state.workspace === null ? null : { id: state.workspace.id, standing: state.workspace.standing, role: state.workspace.role ?? null, privileges: [...(state.workspace.privileges ?? [])] },
		};
	}
	if (state.status === 'signed-out') return { status: 'signed-out', reason: state.reason };
	return { status: 'loading' };
}

/**
 * Whether a call goes to the app's own origin, where the session's bearer may go: a path on it, or an address whose
 * origin is exactly the app's. Anything else (Bridge, another API, `//host`) gets no bearer.
 */
export function isOwnOrigin(url: string, origin: string): boolean {
	if (url.startsWith('/') && !url.startsWith('//') && !url.startsWith('/\\')) return true;
	try {
		return new URL(url).origin === new URL(origin).origin;
	} catch {
		return false;
	}
}

/**
 * Whether Angular's build is loading the server (to find its routes, or to prerender): the CLI loads the server's code
 * from memory under `.angular/prerender-root/`, so this module's own address says so. A running server never is.
 */
export function buildingAt(url: string): boolean {
	return /[/\\]\.angular[/\\]prerender-root[/\\]/.test(decodeURIComponent(url));
}

/** Why a page renders on the server without the session, and the fix (Q5: session mode is the default with SSR). */
export const NO_SERVER_SESSION =
	"[bridge] This page renders on the server, so the server signs people in (server session mode). In server.ts, add " +
	"app.use(bridgeSession({ session: { secret: [your session secret] } })) from '@nebulr-group/bridge-angular/server' " +
	"before Angular's handler (the app's own secret, at least 32 characters, kept in the server's secrets, separate from " +
	'the app key), and pass its result to Angular: angularApp.handle(req, { bridge: res.locals[\'bridge\'] }). Or render ' +
	'this route in the browser only (RenderMode.Client in app.routes.server.ts).';

// Signing in, in server session mode: the app's server starts the sign-in, never this page. The page asks its own
// server's `start` route for a sign-in request, then signs in on that request: with the app's own forms
// (`request.use(id)`, so every finished step hands the browser to the server's callback with the code), or on Bridge's
// hosted page (the answer's `url`). The page never holds a verifier and never trades a code. As bridge-svelte's.

/** What the server's `start` route answers: the sign-in request, and Bridge's hosted page on it (null when it has none). */
export interface ServerSignInStart {
	readonly request: string;
	readonly url: string | null;
}

/** Asks the app's server to start a sign-in that comes back to `returnTo` (a path on this app). */
export async function startServerSignIn(base: string, returnTo: string | null, fetchFn: typeof fetch = fetch): Promise<ServerSignInStart> {
	let response: Response;
	try {
		response = await fetchFn(`${base}/start`, {
			method: 'POST',
			headers: { accept: 'application/json', 'content-type': 'application/json' },
			body: JSON.stringify(returnTo === null ? {} : { returnTo }),
			credentials: 'same-origin',
		});
	} catch (cause) {
		throw new BridgeError('network', "The app's server could not be reached to start signing in.", { cause });
	}
	const answer = (await response.json().catch(() => null)) as Record<string, unknown> | null;
	const code = typeof answer?.['code'] === 'string' ? answer['code'] : null;
	const message = typeof answer?.['message'] === 'string' ? answer['message'] : `The app's server answered ${String(response.status)} to start signing in.`;
	if (response.status === 429) {
		const retry = Number(response.headers.get('retry-after'));
		throw new BridgeError('rate-limited', message, { status: 429, code, ...(Number.isFinite(retry) && retry > 0 ? { retryAfterSeconds: retry } : {}) });
	}
	if (!response.ok || answer === null || typeof answer['request'] !== 'string') {
		throw new BridgeError(response.status === 500 && code === 'misconfigured' ? 'misconfigured' : 'unavailable', message, { status: response.status, code });
	}
	return { request: answer['request'], url: typeof answer['url'] === 'string' ? answer['url'] : null };
}

/**
 * Makes the page's forms sign in on a request the app's server started, once per page client: a request already in use
 * is kept, so moving between the sign-in and sign-up forms starts no second one.
 */
export async function useServerSignIn(client: Bridge, base: string, returnTo: string | null, fetchFn: typeof fetch = fetch): Promise<void> {
	if ((await client.request.current()) !== null) return;
	const { request } = await startServerSignIn(base, returnTo, fetchFn);
	await client.request.use(request);
}

/** Bridge's hosted page on a request the server started, on its sign-up form when asked. */
export function hostedPageOn(start: ServerSignInStart, page: 'sign-in' | 'sign-up'): string | null {
	if (start.url === null) return null;
	const url = new URL(start.url);
	if (page === 'sign-up') url.searchParams.set('page', 'sign-up');
	return url.toString();
}
