/**
 * `@nebulr-group/bridge-angular/server`: the server sign-in session for Angular apps that render on the server
 * (TBP-1319, server session design rev 2, section 9.2). One Express middleware, placed before Angular's handler:
 *
 * ```ts
 * // server.ts
 * import { bridgeSession } from '@nebulr-group/bridge-angular/server';
 *
 * app.use(bridgeSession({ session: { secret: process.env['BRIDGE_SESSION_SECRET'] } }));
 * app.use((req, res, next) => {
 *   angularApp
 *     .handle(req, { bridge: res.locals['bridge'] })
 *     .then((response) => (response ? writeResponseToNodeResponse(response, res) : next()))
 *     .catch(next);
 * });
 * ```
 *
 * The middleware answers the session routes (`<base>/start`, `/callback`, `/token`, `/workspace`, `/sign-out`), opens
 * the session on every other request (renewing it when needed), writes the session cookies, puts the session's bearer on
 * the request for the app's own API routes behind it, and puts who is signed in on `res.locals.bridge.session`. Angular
 * reads that from the request context: provideBridge()'s guard decides pages on the server by the same rules as in the
 * browser, calls the render makes to the app's own origin carry the bearer, and the state (never a token) goes to the
 * browser, which then takes 5-minute access tokens from the server.
 */
import type { SessionState } from '@nebulr-group/bridge-auth-core';
import { BridgeRefusal, createBridgeServer, type Actor, type BridgeServer, type BridgeServerOptions, type Hint, type ServerSessionOptions } from '@nebulr-group/bridge-auth-core/server';
import type { RequestBridge, ServerFlagReader } from '@nebulr-group/bridge-angular/internal/core';
import { HINTS_TIMEOUT_MS, serverHints } from './hints';
import { buildingAt, SERVER_PART, VERSION } from './shared';

/** The parts of Node's (and Express's) request the middleware reads. */
interface NodeRequest {
	readonly method?: string | undefined;
	readonly url?: string | undefined;
	readonly originalUrl?: string | undefined;
	readonly headers: Record<string, string | string[] | undefined>;
	readonly ip?: string | undefined;
	readonly protocol?: string | undefined;
	readonly socket?: { readonly remoteAddress?: string | undefined; readonly encrypted?: boolean | undefined } | undefined;
	readonly body?: unknown;
	[Symbol.asyncIterator]?(): AsyncIterator<unknown>;
}

/** The parts of Node's (and Express's) response the middleware writes. */
interface NodeResponse {
	statusCode: number;
	locals?: Record<string, unknown>;
	readonly headersSent?: boolean;
	getHeader(name: string): number | string | readonly string[] | undefined;
	setHeader(name: string, value: number | string | readonly string[]): unknown;
	end(chunk?: Uint8Array | string): unknown;
}

/** What `bridgeSession` takes: auth-core's server options, with the issuer, the app key and the secret read from the server's environment when left out. */
interface SessionOptions extends Omit<BridgeServerOptions, 'issuer' | 'session'> {
	/** The issuer, as for the browser. @default process.env.BRIDGE_ISSUER */
	readonly issuer?: string;
	/** The app's own key (secret). @default process.env.BRIDGE_APP_KEY */
	readonly appKey?: string;
	/**
	 * The session: `secret` is the app's own list of secrets that seal the cookies (at least one, each at least 32
	 * characters, separate from the app key; the first seals, every one opens), `base` where the session routes are
	 * (`/auth/session`), `origin` the app's public origin when a proxy hides it. @default secret: process.env.BRIDGE_SESSION_SECRET
	 */
	readonly session?: Partial<ServerSessionOptions>;
	/**
	 * How the server learns of ended sessions and removed members. Angular's server rendering replaces the global `Event`
	 * with its own, so Node's WebSocket cannot open auth-core's live notices in the same process: the list is polled
	 * instead (every 5 seconds; a refusal comes within about 10 seconds). @default 'polling'
	 */
	readonly revocationUpdates?: 'live' | 'polling';
	/**
	 * The app's hints for the route rules the render decides: `(request, actor) => hints | Promise<hints>`, `actor`
	 * being the verified caller, or null for a visitor. Asked at most once per request, only when a rule's flag is read,
	 * before provideBridge()'s guard decides the page on the server. It runs for every page request with a flag rule:
	 * keep it to a quick lookup, cached per workspace. Fails closed: if it throws or takes longer than `hintsTimeoutMs`,
	 * the page is decided with no app hints (a flag that needs one stays off), with a `[bridge]` warning once per
	 * process. Keys starting with `bridge:` are left out; who the person is always comes from the token.
	 */
	readonly hints?: (request: NodeRequest, actor: Actor | null) => Readonly<Record<string, Hint>> | Promise<Readonly<Record<string, Hint>>>;
	/** How long `hints` may take. @default 2000 */
	readonly hintsTimeoutMs?: number;
}

const env = (name: string): string | undefined => (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.[name];

const ROUTES = ['start', 'callback', 'token', 'workspace', 'sign-out'];
const NO_FLAGS: ServerFlagReader = { enabled: () => false };

/**
 * The server sign-in session as Express middleware (TBP-1319). Refuses to start without the app key or the session's
 * secret, with a `[bridge] …` message: a server that could seal no cookie never runs quietly.
 */
export function bridgeSession(options: SessionOptions = {}): (req: NodeRequest, res: NodeResponse, next: (error?: unknown) => void) => Promise<void> {
	// `ng build` loads server.ts to find the app's routes, without the server's secrets: nothing is checked or made then,
	// and no request is answered (a prerendered page has no request, and no session).
	if (building()) return async (_req, _res, next) => next();
	const issuer = options.issuer ?? env('BRIDGE_ISSUER');
	if (typeof issuer !== 'string' || issuer.trim() === '') {
		throw new Error("[bridge] bridgeSession has no issuer. Pass `issuer`, or set BRIDGE_ISSUER in the server's environment: the issuer from your app's settings in Bridge.");
	}
	const appKey = options.appKey ?? env('BRIDGE_APP_KEY');
	if (typeof appKey !== 'string' || appKey.trim() === '') {
		throw new Error(
			"[bridge] bridgeSession has no app key. Pass `appKey`, or set BRIDGE_APP_KEY in the server's environment (never in an environment file the browser gets): the server trades sign-in codes, renews and ends sessions with it, and reads the app's revocation list with it.",
		);
	}
	const { session: given, issuer: _issuer, appKey: _appKey, hints, hintsTimeoutMs = HINTS_TIMEOUT_MS, ...rest } = options;
	if (hints !== undefined && typeof hints !== 'function') throw new Error('[bridge] bridgeSession({ hints }) is a function (request, actor) => hints.');
	if (!(Number.isFinite(hintsTimeoutMs) && hintsTimeoutMs > 0)) throw new Error(`[bridge] bridgeSession({ hintsTimeoutMs }) is a number of milliseconds above 0; got ${String(hintsTimeoutMs)}.`);
	const secret = given?.secret ?? env('BRIDGE_SESSION_SECRET') ?? '';
	const session: ServerSessionOptions = { ...given, secret };
	// auth-core refuses a missing or short secret, a bad base or origin, with its own `[bridge] …` message.
	const server: BridgeServer = createBridgeServer({ ...rest, revocationUpdates: rest.revocationUpdates ?? 'polling', issuer: issuer.trim(), appKey, session, packages: [{ name: 'bridge-angular', version: VERSION }, ...(rest.packages ?? [])] });
	const base = session.base ?? '/auth/session';

	return async function bridgeSessionMiddleware(req, res, next): Promise<void> {
		try {
			const origin = originOf(req, session.origin);
			const path = pathOf(req);
			const name = path.startsWith(`${base}/`) ? path.slice(base.length + 1) : null;
			const method = (req.method ?? 'GET').toUpperCase();
			// The session routes. A GET to one of the POST routes is left to the app (base `/auth` shares its addresses with
			// the sign-in pages).
			if (name !== null && ROUTES.includes(name) && (name === 'callback' || method !== 'GET')) {
				const request = await requestOf(req, origin, path, true);
				const answered = await server.session.handle(request, { ...(addressOf(req) === undefined ? {} : { address: addressOf(req) as string }) });
				if (answered !== null) {
					await send(res, answered);
					return;
				}
			}
			let resolved: Awaited<ReturnType<BridgeServer['session']['resolve']>>;
			try {
				resolved = await server.session.resolve(await requestOf(req, origin, path, false));
			} catch (failure) {
				// 403 cross-site for a write known only by the cookies; 503 while Bridge cannot renew the token.
				if (failure instanceof BridgeRefusal) {
					await send(res, failure.response());
					return;
				}
				throw failure;
			}
			if (resolved !== null && resolved.setCookie.length > 0) keepCookies(res, resolved.setCookie);
			const actor = resolved?.actor ?? null;
			// The app's own API routes behind this middleware see an ordinary bearer request. After an ended session it is
			// still the old token, so their check answers 401 `revoked`, as for any bearer.
			if (resolved?.authorization) (req.headers as Record<string, string | string[] | undefined>)['authorization'] = resolved.authorization;
			// The render's own calls carry the bearer only while someone is signed in.
			const authorization = actor !== null && actor.kind === 'person' ? resolved?.authorization ?? null : null;
			let flags: Promise<ServerFlagReader> | null = null;
			// The same key as the app's side reads (`Symbol.for`), typed there.
			const bridge = {
				session: sessionStateOf(actor, authorization, resolved !== null && actor === null),
				[SERVER_PART]: {
					authorization,
					origin,
					base,
					flags: () =>
						(flags ??= (hints === undefined ? Promise.resolve({}) : serverHints(hints, [req, actor] as [NodeRequest, Actor | null], hintsTimeoutMs))
							// The app's hints for this request decide the page's flag rules. With no one signed in, what Bridge shows any
							// visitor: only flags with no rule; hints change nothing (forRequest gives a visitor nothing).
							.then((appHints) => (authorization === null ? server.flags.forVisitor(appHints) : server.flags.forRequest({ headers: new Headers({ authorization }) }, appHints)))
							.then((set): ServerFlagReader => ({ enabled: (key: string) => set.enabled(key) }))
							.catch(() => NO_FLAGS)),
				},
			} as unknown as RequestBridge;
			res.locals ??= {};
			res.locals['bridge'] = bridge;
			next();
		} catch (error) {
			next(error);
		}
	};
}

/** Whether Angular's build is loading this server (see buildingAt). */
function building(): boolean {
	try {
		return buildingAt(import.meta.url);
	} catch {
		return false;
	}
}

/** The app's public origin: `session.origin`, else the request's own (Express's `req.protocol` follows `trust proxy`). */
function originOf(req: NodeRequest, fixed: string | undefined): string {
	if (fixed !== undefined) return fixed.replace(/\/$/, '');
	const protocol = req.protocol ?? (req.socket?.encrypted ? 'https' : 'http');
	const host = headerOf(req, 'host') ?? 'localhost';
	return `${protocol}://${host}`;
}

/** The request's path, without its query, as the app sees it (Express's `originalUrl` survives mounting). */
function pathOf(req: NodeRequest): string {
	const url = req.originalUrl ?? req.url ?? '/';
	try {
		return new URL(url, 'http://localhost').pathname;
	} catch {
		return '/';
	}
}

function headerOf(req: NodeRequest, name: string): string | undefined {
	const value = req.headers[name];
	return Array.isArray(value) ? value[0] : value;
}

/** The client's address, which sign-in starts are limited by (Express's `req.ip` follows `trust proxy`). */
function addressOf(req: NodeRequest): string | undefined {
	return req.ip ?? req.socket?.remoteAddress ?? undefined;
}

/**
 * The request as a Fetch `Request` for auth-core. Only a session route's body is read: any other request's body stays in
 * its stream for the app's own routes.
 */
async function requestOf(req: NodeRequest, origin: string, path: string, withBody: boolean): Promise<Request> {
	const headers = new Headers();
	for (const [name, value] of Object.entries(req.headers)) {
		if (value === undefined || name.startsWith(':')) continue;
		for (const one of Array.isArray(value) ? value : [value]) headers.append(name, one);
	}
	const url = new URL(req.originalUrl ?? req.url ?? path, origin);
	const method = (req.method ?? 'GET').toUpperCase();
	const body = withBody && method !== 'GET' && method !== 'HEAD' ? await bodyOf(req) : undefined;
	return new Request(url, { method, headers, ...(body === undefined ? {} : { body }) });
}

/** A session route's body: as a body parser left it on `req.body`, else read from the stream. */
async function bodyOf(req: NodeRequest): Promise<string | undefined> {
	const parsed = req.body;
	if (typeof parsed === 'string') return parsed;
	if (parsed instanceof Uint8Array) return new TextDecoder().decode(parsed);
	if (parsed !== undefined && parsed !== null && typeof parsed === 'object' && Object.keys(parsed).length > 0) return JSON.stringify(parsed);
	if (typeof req[Symbol.asyncIterator] !== 'function') return undefined;
	const decoder = new TextDecoder();
	let text = '';
	for await (const chunk of req as AsyncIterable<unknown>) {
		text += typeof chunk === 'string' ? chunk : decoder.decode(chunk as Uint8Array, { stream: true });
		if (text.length > 64 * 1024) break;
	}
	text += decoder.decode();
	return text === '' ? undefined : text;
}

/** Writes auth-core's answer to the Node response: status, headers, every Set-Cookie line, body. */
async function send(res: NodeResponse, response: Response): Promise<void> {
	res.statusCode = response.status;
	response.headers.forEach((value, name) => {
		if (name !== 'set-cookie') res.setHeader(name, value);
	});
	const cookies = response.headers.getSetCookie();
	if (cookies.length > 0) keepCookies(res, cookies);
	const body = response.body === null ? undefined : new Uint8Array(await response.arrayBuffer());
	res.end(body);
}

const KEPT = Symbol.for('@nebulr-group/bridge-angular/kept-cookies');

/**
 * Adds the session's Set-Cookie lines to the response, and keeps them there whatever answers it: a rendered page, a
 * redirect from a guard, an error. Angular's `writeResponseToNodeResponse` sets `Set-Cookie` with the render's own
 * cookies (replacing what is there), and Express's `res.append` sets the whole list again: both keep these lines.
 */
function keepCookies(res: NodeResponse, lines: readonly string[]): void {
	const holder = res as NodeResponse & { [KEPT]?: string[] };
	if (holder[KEPT] === undefined) {
		const kept: string[] = [];
		holder[KEPT] = kept;
		const setHeader = res.setHeader.bind(res);
		res.setHeader = (name: string, value: number | string | readonly string[]) => {
			if (name.toLowerCase() !== 'set-cookie') return setHeader(name, value);
			const given = (Array.isArray(value) ? value : [String(value)]) as string[];
			return setHeader(name, [...kept, ...given.filter((line) => !kept.includes(line))]);
		};
	}
	const kept = holder[KEPT] as string[];
	const existing = res.getHeader('set-cookie');
	const before = existing === undefined ? [] : Array.isArray(existing) ? (existing as string[]) : [String(existing)];
	for (const line of lines) if (!kept.includes(line)) kept.push(line);
	res.setHeader('set-cookie', before.filter((line) => !kept.includes(line)));
}

/** The `email_verified` claim of a token the server has verified, read again (identity comes only from the token). */
function emailVerifiedOf(authorization: string | null): boolean {
	const token = authorization?.replace(/^Bearer\s+/i, '') ?? '';
	const payload = token.split('.')[1];
	if (payload === undefined) return false;
	try {
		const json = atob(payload.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(payload.length / 4) * 4, '='));
		return (JSON.parse(json) as { email_verified?: unknown }).email_verified === true;
	} catch {
		return false;
	}
}

/**
 * Who is signed in, read only from the verified token: never a token. `session-ended` when the request's session
 * cookies were refused and cleared.
 */
function sessionStateOf(actor: Actor | null, authorization: string | null, ended: boolean): SessionState {
	if (actor === null || actor.kind !== 'person') return { status: 'signed-out', reason: ended ? 'session-ended' : 'never-signed-in' };
	return {
		status: 'signed-in',
		user: { id: actor.id, email: actor.email ?? null, emailVerified: emailVerifiedOf(authorization) },
		// The person's role and privileges, from the verified token: for display and the app's own choices, never a gate on the page.
		workspace: actor.workspaceId === null ? null : { id: actor.workspaceId, standing: actor.standing, role: actor.role ?? null, privileges: actor.privileges ?? [] },
	};
}
