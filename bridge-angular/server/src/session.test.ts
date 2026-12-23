// @vitest-environment node
/**
 * The server sign-in session in `bridgeSession` (TBP-1319), against auth-core's strict session stand-in (G1, G2, G5):
 * the conformance rows copied unchanged from auth-core (`test-fixtures/conformance/server-session.ts`), then what only
 * the Angular server entry has: the request context for Angular, the cookies kept on every answer, the body left for
 * the app's own routes.
 *
 * Each request runs the way Express runs it: the middleware with a Node-style request and response, then (when it calls
 * `next`) the app's own API route behind it. The API route is the app's backend (bridge-express or bridge-nestjs): it
 * decides with auth-core's `require` on the request as the middleware left it.
 */
import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { BridgeRefusal, createBridgeServer, type BridgeServer, type BridgeServerOptions } from '@nebulr-group/bridge-auth-core/server';
import { SERVER_SESSION, type Scenario, type SessionRow } from '../../test-fixtures/conformance/server-session';
import { APP } from '../../test-fixtures/signed/fixtures';
import { ALICE, APP_KEY, APP_ORIGIN, ISSUER, SESSION_SECRET, sessionStandIn, type Person, type SessionStandIn } from '../../test-fixtures/signed/session-stand-in';
// auth-core's own sealing, for the row with a refresh cookie sealed for another issuer (not a public export).
import { seal, sealKeys } from '../../../node_modules/@nebulr-group/bridge-auth-core/dist/server/session-seal.js';
import { SERVER_PART, type RequestBridge } from '@nebulr-group/bridge-angular/internal/core';
import { bridgeSession } from './index';
import { resetHintsWarning } from './hints';

const BOB: Person = { id: 'usr-bob', email: 'bob@acme.test', workspaces: ['ws-acme'] };
const SECRET_A = 'a'.repeat(32) + '-first-secret-of-this-app';
const SECRET_B = 'b'.repeat(32) + '-second-secret-of-this-app';
const H = createHash('sha256').update(APP).digest('hex').slice(0, 8);
const RT = `__Host-bridge-rt-${H}`;
const AT = `__Host-bridge-at-${H}`;

type Middleware = ReturnType<typeof bridgeSession>;
type Route = 'person' | 'keys-only' | 'page' | 'echo-body';

interface App {
	readonly middleware: Middleware;
	/** The app's own backend: auth-core's `require` on what the middleware left (bridge-express and bridge-nestjs do the same). */
	readonly api: BridgeServer;
}

const opened: BridgeServer[] = [];
afterEach(async () => {
	for (const server of opened.splice(0)) await server.close();
});

/** A browser's cookie jar on the app's origin. */
class Jar {
	readonly cookies = new Map<string, string>();
	take(response: Response): this {
		for (const line of response.headers.getSetCookie()) {
			const [pair] = line.split(';');
			const at = (pair as string).indexOf('=');
			const name = (pair as string).slice(0, at);
			if (/Max-Age=0(;|$)/.test(line)) this.cookies.delete(name);
			else this.cookies.set(name, (pair as string).slice(at + 1));
		}
		return this;
	}
	header(): string {
		return [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; ');
	}
	copy(): Jar {
		const jar = new Jar();
		for (const [name, value] of this.cookies) jar.cookies.set(name, value);
		return jar;
	}
	named(part: string): string | undefined {
		return [...this.cookies.keys()].find((name) => name.includes(part));
	}
}

interface Send {
	readonly method?: string;
	readonly body?: unknown;
	readonly origin?: string | null;
	readonly headers?: Record<string, string>;
	readonly at?: string;
}

function requestTo(path: string, jar: Jar | null, send: Send = {}): Request {
	const method = send.method ?? 'GET';
	const headers: Record<string, string> = { ...send.headers };
	if (jar !== null && jar.cookies.size > 0) headers['cookie'] = jar.header();
	const origin = send.origin === undefined ? (method === 'GET' ? null : APP_ORIGIN) : send.origin;
	if (origin !== null) headers['origin'] = origin;
	if (send.body !== undefined) headers['content-type'] = 'application/json';
	return new Request(`${send.at ?? APP_ORIGIN}${path}`, { method, headers, ...(send.body === undefined ? {} : { body: JSON.stringify(send.body) }) });
}

/** Node's response, as far as the middleware and Angular's writeResponseToNodeResponse use it. */
class NodeResponse {
	statusCode = 200;
	locals: Record<string, unknown> = {};
	readonly headers = new Map<string, number | string | readonly string[]>();
	body: Uint8Array | string | undefined;
	ended = false;
	getHeader(name: string) {
		return this.headers.get(name.toLowerCase());
	}
	setHeader(name: string, value: number | string | readonly string[]) {
		this.headers.set(name.toLowerCase(), value);
		return this;
	}
	end(chunk?: Uint8Array | string) {
		this.body = chunk;
		this.ended = true;
	}
	/** Express's `res.append`: the whole list set again. */
	append(name: string, value: string) {
		const before = this.getHeader(name);
		const list = before === undefined ? [] : Array.isArray(before) ? [...(before as string[])] : [String(before)];
		this.setHeader(name, [...list, value]);
	}
	toResponse(): Response {
		const headers = new Headers();
		for (const [name, value] of this.headers) for (const one of Array.isArray(value) ? value : [String(value)]) headers.append(name, one as string);
		const status = this.statusCode;
		return new Response(status === 204 || status === 304 || this.body === undefined || this.body === '' ? null : this.body, { status, headers });
	}
}

interface Ran {
	readonly response: Response;
	readonly bridge: RequestBridge | undefined;
	/** Whether the request went on to the app (the middleware called `next`). */
	readonly passed: boolean;
	/** The request as the app's routes see it. */
	readonly req: { headers: Record<string, string | string[] | undefined> };
}

/** One request through the middleware and on to the app's route, as Express runs it. */
async function express(app: App, request: Request, options: { route?: Route; address?: string; trustProtocol?: boolean } = {}): Promise<Ran> {
	const url = new URL(request.url);
	const headers: Record<string, string | string[] | undefined> = { host: url.host };
	request.headers.forEach((value, name) => (headers[name] = value));
	const text = request.body === null ? '' : await request.text();
	let streamRead = false;
	const req = {
		method: request.method,
		url: `${url.pathname}${url.search}`,
		originalUrl: `${url.pathname}${url.search}`,
		headers,
		ip: options.address ?? '203.0.113.7',
		protocol: url.protocol.slice(0, -1),
		socket: { remoteAddress: options.address ?? '203.0.113.7' },
		async *[Symbol.asyncIterator]() {
			streamRead = true;
			if (text !== '') yield new TextEncoder().encode(text);
		},
	};
	const res = new NodeResponse();
	let passed = false;
	let failed: unknown;
	await app.middleware(req, res, (error?: unknown) => {
		passed = true;
		failed = error;
	});
	if (failed !== undefined) throw failed;
	if (passed) await route(app, options.route ?? 'person', req, res, () => (streamRead ? null : text));
	const bridge = res.locals['bridge'] as RequestBridge | undefined;
	return { response: res.toResponse(), bridge, passed, req };
}

/** The app's routes behind the middleware: an API route for a person, one for keys only, a page, one that reads its body. */
async function route(app: App, kind: Route, req: { method: string; headers: Record<string, string | string[] | undefined> }, res: NodeResponse, body: () => string | null): Promise<void> {
	const json = (status: number, value: unknown) => {
		res.statusCode = status;
		res.setHeader('content-type', 'application/json');
		res.end(JSON.stringify(value));
	};
	if (kind === 'page') return json(200, { page: true });
	if (kind === 'echo-body') return json(200, { body: body() });
	const headers = new Headers();
	for (const [name, value] of Object.entries(req.headers)) if (typeof value === 'string') headers.set(name, value);
	try {
		const actor = await app.api.require({ headers, method: req.method }, kind === 'keys-only' ? { accept: 'api_token', featureFlag: 'reports' } : {});
		json(200, { caller: actor.kind, id: actor.id, email: actor.email ?? null });
	} catch (failure) {
		if (!(failure instanceof BridgeRefusal)) throw failure;
		const answer = failure.response();
		res.statusCode = answer.status;
		answer.headers.forEach((value, name) => res.setHeader(name, value));
		res.end(await answer.text());
	}
}

const COMMON: Partial<BridgeServerOptions> = { revocationUpdates: 'polling', revocationIntervalMs: 20, usageFlushMs: 60_000 };

function appFor(bridge: SessionStandIn, options: Record<string, unknown> = {}): App {
	const { session, ...rest } = options as { session?: Record<string, unknown> };
	const middleware = bridgeSession({ issuer: ISSUER, appKey: APP_KEY, fetch: bridge.fetch, ...COMMON, session: { secret: SESSION_SECRET, ...session }, ...rest } as never);
	const api = createBridgeServer({ issuer: ISSUER, appKey: APP_KEY, fetch: bridge.fetch, ...COMMON, ...rest } as BridgeServerOptions);
	opened.push(api);
	return { middleware, api };
}

/** Signs a person in through the session routes, as the page and Bridge's sign-in steps do. */
async function signIn(bridge: SessionStandIn, app: App, jar: Jar, options: { person?: Person; returnTo?: string; address?: string } = {}): Promise<Response> {
	const started = (await express(app, requestTo('/auth/session/start', jar, { method: 'POST', body: { returnTo: options.returnTo ?? '/dashboard' } }), { address: options.address ?? '203.0.113.7' })).response;
	if (started.status !== 200) throw new Error(`start answered ${String(started.status)}: ${await started.text()}`);
	jar.take(started);
	const { request } = (await started.json()) as { request: string };
	const back = new URL(bridge.approve(request, options.person));
	const returned = (await express(app, requestTo(`${back.pathname}${back.search}`, jar))).response;
	jar.take(returned);
	return returned;
}

const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

async function until<T>(ask: () => Promise<T>, done: (value: T) => boolean): Promise<T> {
	let value = await ask();
	for (let tries = 0; !done(value) && tries < 100; tries += 1) {
		await tick(20);
		value = await ask();
	}
	return value;
}

async function signedIn(options: Record<string, unknown> = {}) {
	const bridge = await sessionStandIn();
	const app = appFor(bridge, options);
	const jar = new Jar();
	await signIn(bridge, app, jar);
	return { bridge, app, jar };
}

function sessionLines(response: Response): string[] {
	return response.headers.getSetCookie().filter((line) => line.startsWith(`${RT}=`) || line.startsWith(`${AT}=`));
}

interface Prepared {
	readonly app: App;
	readonly bridge: SessionStandIn;
	readonly request: Request;
	readonly address?: string;
	readonly sessionPerson?: string;
	readonly bearerPerson?: string;
	readonly after?: (response: Response) => Promise<void>;
}

/** Sets up one row's situation and the request it sends: auth-core's setups, through the middleware. */
async function prepare(row: SessionRow): Promise<Prepared> {
	const scenario: Scenario = row.scenario;
	const path = row.target === 'person' || row.target === 'keys-only' ? '/api/me' : `/auth/session/${row.target}`;
	const method = row.method ?? (row.target === 'person' || row.target === 'keys-only' || row.target === 'callback' ? 'GET' : 'POST');
	const send = (jar: Jar | null, extra: Send = {}) => requestTo(path, jar, { method, ...extra });

	if (scenario === 'plain-http') {
		const bridge = await sessionStandIn();
		return { bridge, app: appFor(bridge), request: requestTo(path, null, { method, at: 'http://app.example.test', origin: 'http://app.example.test' }) };
	}
	if (scenario === 'start-over-limit') {
		const bridge = await sessionStandIn();
		const app = appFor(bridge);
		for (let i = 0; i < 10; i += 1) expect((await express(app, requestTo('/auth/session/start', null, { method: 'POST', body: {} }), { address: '198.51.100.9' })).response.status).toBe(200);
		return { bridge, app, request: send(null, { body: {} }), address: '198.51.100.9' };
	}
	if (scenario.startsWith('callback-') || scenario === 'sign-in-over-session') {
		const bridge = await sessionStandIn();
		const app = appFor(bridge);
		const jar = new Jar();
		let oldSession: string | null = null;
		if (scenario === 'sign-in-over-session') {
			await signIn(bridge, app, jar);
			oldSession = [...bridge.sessions.keys()][0] as string;
		}
		const started = (await express(app, requestTo('/auth/session/start', jar, { method: 'POST', body: { returnTo: scenario === 'callback-bad-return' ? 'https://evil.test/x' : '/dashboard' } }))).response;
		jar.take(started);
		const { request } = (await started.json()) as { request: string };
		const back = new URL(bridge.approve(request));
		if (scenario === 'callback-wrong-state') back.searchParams.set('state', `${back.searchParams.get('state') as string}x`);
		if (scenario === 'callback-wrong-iss') back.searchParams.set('iss', 'https://evil.test/identity-access/apps/app-acme');
		if (scenario === 'callback-no-flow') for (const name of [...jar.cookies.keys()]) if (name.includes('bridge-flow-')) jar.cookies.delete(name);
		const flowName = jar.named('bridge-flow-');
		return {
			bridge,
			app,
			request: requestTo(`${back.pathname}${back.search}`, jar),
			after: async (response) => {
				if (row.then === 'old-session-ended') {
					const ended = await until(async () => bridge.sessions.get(oldSession as string)?.ended, (value) => value === true);
					expect(ended).toBe(true);
				}
				if (row.then === 'flow-cookie-deleted') expect(response.headers.getSetCookie().find((line) => line.startsWith(`${flowName as string}=`))).toMatch(/Max-Age=0(;|$)/);
			},
		};
	}
	if (scenario === 'list-behind') {
		const made = await signedIn({ strictLagMs: 150, maxLagMs: 300_000 });
		await express(made.app, requestTo('/api/me', made.jar));
		made.bridge.setListDown(true);
		await tick(400);
		return { ...made, request: send(made.jar) };
	}
	if (scenario === 'older-key' || scenario === 'wrong-key-refresh') {
		const bridge = await sessionStandIn();
		const before = appFor(bridge, { session: { secret: SECRET_A } });
		const jar = new Jar();
		await signIn(bridge, before, jar);
		if (scenario === 'wrong-key-refresh') jar.cookies.delete(AT);
		const app = appFor(bridge, { session: { secret: scenario === 'older-key' ? [SECRET_B, SECRET_A] : SECRET_B } });
		return { bridge, app, request: send(jar) };
	}

	const made = await signedIn();
	const { bridge, app, jar } = made;
	const sessionId = [...bridge.sessions.keys()][0] as string;
	switch (scenario) {
		case 'fresh':
			return { ...made, request: send(jar), sessionPerson: ALICE.id };
		case 'expired-access':
			jar.cookies.delete(AT);
			return { ...made, request: send(jar), sessionPerson: ALICE.id };
		case 'previous-unused': {
			const old = jar.copy();
			jar.cookies.delete(AT);
			await express(app, requestTo('/api/me', jar));
			old.cookies.delete(AT);
			return { ...made, request: send(old) };
		}
		case 'previous-used': {
			const old = jar.copy();
			for (let i = 0; i < 2; i += 1) {
				jar.cookies.delete(AT);
				jar.take((await express(app, requestTo('/api/me', jar))).response);
			}
			old.cookies.delete(AT);
			return { ...made, request: send(old) };
		}
		case 'ended-at-bridge':
		case 'removed-member': {
			const access = jar.cookies.get(AT) as string;
			if (scenario === 'ended-at-bridge') await bridge.endSession(sessionId);
			else await bridge.removeMember(ALICE.id, 'ws-acme');
			const refused = await until(async () => (await express(app, requestTo('/api/me', null, { headers: { authorization: `Bearer ${access}` } }))).response.status, (status) => status === 401);
			expect(refused).toBe(401);
			return { ...made, request: send(jar) };
		}
		case 'tampered-refresh': {
			const value = jar.cookies.get(RT) as string;
			jar.cookies.set(RT, `${value.slice(0, -4)}${value.slice(-4) === 'AAAA' ? 'BBBB' : 'AAAA'}`);
			return { ...made, request: send(jar) };
		}
		case 'other-issuer-refresh': {
			const keys = await sealKeys([SESSION_SECRET]);
			jar.cookies.set(RT, await seal(keys, RT, 'https://other-bridge.test/identity-access/apps/app-acme', 'some-refresh-token'));
			jar.cookies.delete(AT);
			return { ...made, request: send(jar) };
		}
		case 'other-app-cookies': {
			const other = new Jar();
			other.cookies.set('__Host-bridge-rt-0badc0de', jar.cookies.get(RT) as string);
			other.cookies.set('__Host-bridge-at-0badc0de', jar.cookies.get(AT) as string);
			return { ...made, request: send(other) };
		}
		case 'foreign-origin':
			return { ...made, request: send(jar, { origin: 'https://evil.test' }) };
		case 'no-origin-same-site':
			return { ...made, request: send(jar, { origin: null, headers: { 'sec-fetch-site': 'same-origin' } }) };
		case 'bearer-of-another': {
			const bobJar = new Jar();
			await signIn(bridge, app, bobJar, { person: BOB, address: '203.0.113.8' });
			return { ...made, request: send(jar, { headers: { authorization: `Bearer ${bobJar.cookies.get(AT) as string}` } }), sessionPerson: ALICE.id, bearerPerson: BOB.id };
		}
		case 'sign-out-bridge-down': {
			bridge.setDown(true);
			return {
				...made,
				request: send(jar, { body: {} }),
				after: async () => {
					const tries = () => bridge.calls.filter((call) => call.path.endsWith('/revoke')).length;
					const first = tries();
					bridge.setDown(false);
					await tick(1_200);
					expect(tries()).toBeGreaterThan(first);
					expect(bridge.sessions.get(sessionId)?.ended).toBe(true);
				},
			};
		}
		default:
			throw new Error(`No setup for ${scenario}`);
	}
}

describe('server session: the conformance rows, copied unchanged from auth-core', () => {
	const rows = SERVER_SESSION.filter((row) => row.only === undefined);
	it.each(rows.map((row) => [row.line, row] as const))('%s', async (_line, row) => {
		const prepared = await prepare(row);
		const { response } = await express(prepared.app, prepared.request, { route: row.target === 'keys-only' ? 'keys-only' : 'person', ...(prepared.address === undefined ? {} : { address: prepared.address }) });
		const text = await response.clone().text();
		const body = (text === '' ? {} : JSON.parse(text)) as Record<string, unknown>;
		expect({ status: response.status, code: body['code'] }, text).toEqual({ status: row.status, code: row.code ?? body['code'] });
		if (row.message !== undefined) expect(String(body['message'])).toContain(row.message);
		if (row.caller !== undefined) expect(body['caller']).toBe(row.caller);
		if (row.who === 'session') expect(body['id']).toBe(prepared.sessionPerson);
		if (row.who === 'bearer') expect(body['id']).toBe(prepared.bearerPerson);
		for (const [name, value] of Object.entries(row.body ?? {})) expect(body[name]).toEqual(value);
		for (const [name, part] of Object.entries(row.headers ?? {})) expect(String(response.headers.get(name))).toContain(part);
		const lines = sessionLines(response);
		if (row.setCookie === 'none') expect(lines).toEqual([]);
		if (row.setCookie === 'both') expect(lines.map((line) => [line.split('=')[0], /Max-Age=0(;|$)/.test(line)])).toEqual([[RT, false], [AT, false]]);
		if (row.setCookie === 'refresh') expect(lines.map((line) => [line.split('=')[0], /Max-Age=0(;|$)/.test(line)])).toEqual([[RT, false]]);
		if (row.setCookie === 'cleared') {
			expect(lines.length).toBeGreaterThan(0);
			for (const line of lines) expect(line).toMatch(/Max-Age=0(;|$)/);
		}
		await prepared.after?.(response);
	});
});

const html = { accept: 'text/html,application/xhtml+xml' };

describe('server session: what Angular gets (bridge-angular rows)', () => {
	it('gives a signed-out visitor the signed-out state, no bearer for the render', async () => {
		const bridge = await sessionStandIn();
		const ran = await express(appFor(bridge), requestTo('/dashboard', null, { headers: html }), { route: 'page' });
		expect(ran.passed).toBe(true);
		expect(ran.bridge?.session).toEqual({ status: 'signed-out', reason: 'never-signed-in' });
		expect(ran.bridge?.[SERVER_PART]?.authorization).toBeNull();
	});

	it('gives the signed-in person the state read from the verified token, and the bearer only on the server part', async () => {
		const { app, jar } = await signedIn();
		const ran = await express(app, requestTo('/dashboard', jar, { headers: html }), { route: 'page' });
		expect(ran.bridge?.session).toEqual({ status: 'signed-in', user: { id: ALICE.id, email: ALICE.email, emailVerified: true }, workspace: { id: 'ws-acme', standing: 'active', role: 'OWNER', privileges: ['billing:manage', 'users:write'] } });
		expect(ran.bridge?.[SERVER_PART]).toMatchObject({ authorization: `Bearer ${jar.cookies.get(AT) as string}`, origin: APP_ORIGIN, base: '/auth/session' });
		// What a JSON copy of the state holds (as TransferState would write it): never a token.
		expect(JSON.stringify(ran.bridge)).not.toMatch(/eyJ[\w-]+\.[\w-]+\.[\w-]+/);
		expect(ran.req.headers['authorization']).toBe(`Bearer ${jar.cookies.get(AT) as string}`);
	});

	it('reads the flags of the person for a page rule that names one', async () => {
		const { app, jar } = await signedIn();
		const ran = await express(app, requestTo('/reports', jar, { headers: html }), { route: 'page' });
		const flags = await ran.bridge?.[SERVER_PART]?.flags();
		expect(flags?.enabled('reports')).toBe(true);
		expect(flags?.enabled('payroll')).toBe(false);
	});

	it('renews an expired access token on a page load, and the page answer carries both cookies', async () => {
		const { app, jar } = await signedIn();
		jar.cookies.delete(AT);
		const ran = await express(app, requestTo('/dashboard', jar, { headers: html }), { route: 'page' });
		expect(ran.response.status).toBe(200);
		expect(sessionLines(ran.response).map((line) => line.split('=')[0])).toEqual([RT, AT]);
		expect(ran.bridge?.session.status).toBe('signed-in');
	});

	it("keeps the session's cookies when Angular writes its answer (writeResponseToNodeResponse replaces Set-Cookie) and through res.append", async () => {
		const { app, jar } = await signedIn();
		jar.cookies.delete(AT);
		const res = new NodeResponse();
		const url = new URL(`${APP_ORIGIN}/dashboard`);
		await app.middleware({ method: 'GET', url: url.pathname, headers: { host: url.host, cookie: jar.header() }, protocol: 'https' }, res, () => undefined);
		// A guard's redirect, as Angular answers it: its own headers, with a cookie of the app's own.
		res.statusCode = 302;
		res.setHeader('location', '/auth/sign-in');
		res.setHeader('set-cookie', ['theme=dark; Path=/']);
		res.append('set-cookie', 'lang=sv; Path=/');
		res.end();
		const lines = res.toResponse().headers.getSetCookie();
		expect(lines.filter((line) => line.startsWith(`${RT}=`) || line.startsWith(`${AT}=`))).toHaveLength(2);
		expect(lines).toContain('theme=dark; Path=/');
		expect(lines).toContain('lang=sv; Path=/');
		expect(new Set(lines).size).toBe(lines.length);
	});

	it('clears the cookies of an ended session on the page answer, and the state says why', async () => {
		const { bridge, app, jar } = await signedIn();
		const access = jar.cookies.get(AT) as string;
		await bridge.endSession([...bridge.sessions.keys()][0] as string);
		await until(async () => (await express(app, requestTo('/api/me', null, { headers: { authorization: `Bearer ${access}` } }))).response.status, (status) => status === 401);
		const ran = await express(app, requestTo('/dashboard', jar, { headers: html }), { route: 'page' });
		expect(ran.bridge?.session).toEqual({ status: 'signed-out', reason: 'session-ended' });
		expect(ran.bridge?.[SERVER_PART]?.authorization).toBeNull();
		const lines = sessionLines(ran.response);
		expect(lines.length).toBeGreaterThan(0);
		for (const line of lines) expect(line).toMatch(/Max-Age=0(;|$)/);
	});

	it("leaves the body of the app's own writes in their stream", async () => {
		const { app, jar } = await signedIn();
		const ran = await express(app, requestTo('/api/notes', jar, { method: 'POST', body: { note: 'hi' } }), { route: 'echo-body' });
		expect(await ran.response.json()).toEqual({ body: JSON.stringify({ note: 'hi' }) });
	});

	it('reads a session route body that a body parser already read', async () => {
		const bridge = await sessionStandIn();
		const app = appFor(bridge);
		const res = new NodeResponse();
		await app.middleware(
			{ method: 'POST', url: '/auth/session/start', headers: { host: 'app.example.test', origin: APP_ORIGIN, 'content-type': 'application/json' }, protocol: 'https', ip: '203.0.113.7', body: { returnTo: '/x' } },
			res,
			() => undefined,
		);
		expect(res.statusCode).toBe(200);
		expect(JSON.parse(String(new TextDecoder().decode(res.body as Uint8Array)))).toHaveProperty('request');
	});

	it('leaves a GET to a POST session route to the app, so the routes can share /auth with the sign-in pages', async () => {
		const bridge = await sessionStandIn();
		const app = appFor(bridge, { session: { base: '/auth' } });
		const page = await express(app, requestTo('/auth/sign-out', null, { headers: html }), { route: 'page' });
		expect(page.passed).toBe(true);
		const start = await express(app, requestTo('/auth/start', null, { method: 'POST', body: {} }));
		expect(start.response.status).toBe(200);
		expect(start.passed).toBe(false);
	});

	it('takes the public origin from session.origin behind a proxy', async () => {
		const bridge = await sessionStandIn();
		const app = appFor(bridge, { session: { origin: APP_ORIGIN } });
		const ran = await express(app, requestTo('/auth/session/start', null, { method: 'POST', body: {}, at: 'http://10.0.0.5:3000', origin: APP_ORIGIN }));
		expect(ran.response.status).toBe(200);
	});

	it('uses the plain cookie names on localhost, without Secure', async () => {
		const bridge = await sessionStandIn();
		const started = await express(appFor(bridge), requestTo('/auth/session/start', null, { method: 'POST', body: {}, at: 'http://localhost:3201', origin: 'http://localhost:3201' }));
		expect(started.response.status).toBe(200);
		for (const line of started.response.headers.getSetCookie()) {
			expect(line).toMatch(/^bridge-flow-/);
			expect(line).not.toMatch(/Secure/);
		}
	});

});

describe('server session: starting', () => {
	it('refuses to start without a secret, and says how to fix it', async () => {
		const bridge = await sessionStandIn();
		for (const secret of ['', 'too-short', []]) {
			expect(() => appFor(bridge, { session: { secret } })).toThrow(/session mode needs a secret/);
		}
	});

	it('refuses to start without the app key or the issuer, with a [bridge] message', async () => {
		const bridge = await sessionStandIn();
		expect(() => bridgeSession({ issuer: ISSUER, appKey: ' ', fetch: bridge.fetch, session: { secret: SESSION_SECRET } })).toThrow(/^\[bridge\] bridgeSession has no app key/);
		expect(() => bridgeSession({ issuer: '', appKey: APP_KEY, fetch: bridge.fetch, session: { secret: SESSION_SECRET } })).toThrow(/^\[bridge\] bridgeSession has no issuer/);
	});

	it('reads the issuer, the app key and the secret from the environment when left out', async () => {
		const bridge = await sessionStandIn();
		const saved = { ...process.env };
		Object.assign(process.env, { BRIDGE_ISSUER: ISSUER, BRIDGE_APP_KEY: APP_KEY, BRIDGE_SESSION_SECRET: SESSION_SECRET });
		try {
			const middleware = bridgeSession({ fetch: bridge.fetch, ...COMMON });
			const ran = await express({ middleware, api: null as never }, requestTo('/auth/session/start', null, { method: 'POST', body: {} }));
			expect(ran.response.status).toBe(200);
			delete process.env['BRIDGE_SESSION_SECRET'];
			expect(() => bridgeSession({ fetch: bridge.fetch })).toThrow(/session mode needs a secret/);
		} finally {
			process.env = saved;
		}
	});
});

describe('bridgeSession({ hints }): the app hints reach the page rules (TBP-1368)', () => {
	type Hints = Record<string, unknown>;
	/** The stand-in, with Bridge's rule for `dashboard-preview` (on when the hint `betaEnrolled` is true). */
	async function withHints(hints: unknown, more: Record<string, unknown> = {}) {
		const bridge = await sessionStandIn();
		const contexts: Hints[] = [];
		const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
			const request = new Request(input, init);
			if (request.method === 'POST' && request.url.endsWith('/ofrep/v1/evaluate/flags')) {
				const context = ((await request.clone().json()) as { context: Hints }).context;
				contexts.push(context);
				return Response.json({ flags: [{ key: 'dashboard-preview', value: context['betaEnrolled'] === true, reason: 'TARGETING_MATCH' }] });
			}
			// The stand-in lists no visitor flags endpoint: list Bridge's.
			if (request.url.endsWith('/.well-known/openid-configuration')) {
				const metadata = (await (await bridge.fetch(request)).json()) as { bridge_app?: string; bridge_endpoints?: Record<string, Record<string, string>> };
				const v2 = metadata.bridge_endpoints?.['2'];
				if (v2 !== undefined) v2['flags_visitor'] = `${new URL(request.url).origin}/v2/flags/apps/${metadata.bridge_app ?? 'app'}`;
				return Response.json(metadata);
			}
			return bridge.fetch(request);
		}) as typeof fetch;
		const app = appFor(bridge, { fetch: fetchFn, hints, ...more });
		const jar = new Jar();
		await signIn(bridge, app, jar);
		const page = async (who: Jar | null = jar) => {
			const ran = await express(app, requestTo('/preview', who, { headers: html }), { route: 'page' });
			return ran.bridge?.[SERVER_PART];
		};
		return { page, contexts };
	}
	const db = { isBetaEnrolled: async (workspaceId: string) => workspaceId === 'ws-acme' };
	async function quiet<T>(run: (warnings: string[]) => Promise<T>): Promise<T> {
		resetHintsWarning();
		const warnings: string[] = [];
		const real = console.warn;
		console.warn = (message: unknown) => void warnings.push(String(message));
		try {
			return await run(warnings);
		} finally {
			console.warn = real;
		}
	}

	it("decides the page's flag rule on the server with the hints, both ways", async () => {
		const enrolled = await withHints(async (_req: unknown, actor: { workspaceId: string | null } | null) => ({ betaEnrolled: actor?.workspaceId ? await db.isBetaEnrolled(actor.workspaceId) : false }));
		expect((await (await enrolled.page())?.flags())?.enabled('dashboard-preview')).toBe(true);
		const outside = await withHints(() => ({ betaEnrolled: false }));
		expect((await (await outside.page())?.flags())?.enabled('dashboard-preview')).toBe(false);
	});

	it('asks the function once per request, with the verified caller, and only when the flags are read', async () => {
		const callers: unknown[] = [];
		const { page } = await withHints((_req: unknown, actor: { id: string } | null) => {
			callers.push(actor?.id ?? null);
			return { betaEnrolled: true };
		});
		const before = callers.length;
		const part = await page();
		expect(callers.length).toBe(before);
		await part?.flags();
		await part?.flags();
		expect(callers.slice(before)).toEqual([ALICE.id]);
	});

	it("decides a visitor's page with the visitor's hints: on with the hint, off without it", async () => {
		const on = await withHints(() => ({ betaEnrolled: true }));
		expect((await (await on.page(null))?.flags())?.enabled('dashboard-preview')).toBe(true);
		expect(on.contexts.at(-1)).toEqual({ betaEnrolled: true });
		const off = await withHints(() => ({}));
		expect((await (await off.page(null))?.flags())?.enabled('dashboard-preview')).toBe(false);
	});

	it('gives a visitor null for the caller', async () => {
		const callers: unknown[] = [];
		const { page } = await withHints((_req: unknown, actor: unknown) => {
			callers.push(actor);
			return {};
		});
		await (await page(null))?.flags();
		expect(callers.at(-1)).toBeNull();
	});

	it('fails closed when the function throws or takes longer than hintsTimeoutMs, with one [bridge] warning', async () => {
		await quiet(async (warnings) => {
			const failing = await withHints(() => {
				throw new Error('database down');
			});
			expect((await (await failing.page())?.flags())?.enabled('dashboard-preview')).toBe(false);
			expect((await (await failing.page())?.flags())?.enabled('dashboard-preview')).toBe(false);
			expect(warnings.filter((each) => each.startsWith('[bridge]') && each.includes('database down'))).toHaveLength(1);
		});
		await quiet(async (warnings) => {
			const slow = await withHints(() => new Promise((resolve) => setTimeout(() => resolve({ betaEnrolled: true }), 500)), { hintsTimeoutMs: 20 });
			expect((await (await slow.page())?.flags())?.enabled('dashboard-preview')).toBe(false);
			expect(warnings.some((each) => each.includes('20 ms'))).toBe(true);
		});
	});

	it("never sends Bridge's own facts (bridge: keys) from the app's hints", async () => {
		const { page, contexts } = await withHints(() => ({ betaEnrolled: true, 'bridge:billing.entitlement.reports': true }));
		await (await page())?.flags();
		expect(contexts.at(-1)).toEqual({ betaEnrolled: true });
	});

	it('refuses hints that are not a function and a hintsTimeoutMs that is not above 0', async () => {
		const bridge = await sessionStandIn();
		expect(() => appFor(bridge, { hints: { betaEnrolled: true } })).toThrow(/hints/);
		expect(() => appFor(bridge, { hints: () => ({}), hintsTimeoutMs: 0 })).toThrow(/hintsTimeoutMs/);
	});
});
