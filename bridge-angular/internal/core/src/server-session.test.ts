/**
 * The Angular side of the server sign-in session (TBP-1319): while the app renders on the server, provideBridge()'s
 * guard decides pages from the session the middleware put in the request context, the HTTP interceptor puts its bearer
 * on calls to the app's own origin only, and only the state (never a token) goes into TransferState. In the browser, the
 * page takes its tokens from the server by default after a server render, and `session` says what the server said until
 * the client knows.
 */
import { HttpClient, HttpHeaders, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, PLATFORM_ID, REQUEST, REQUEST_CONTEXT, RESPONSE_INIT, TransferState, type Provider } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import type { SessionState } from '@nebulr-group/bridge-auth-core';
import { afterEach, describe, expect, it } from 'vitest';
import { resolveConfig, type BridgeConfig } from './config';
import { provideBridge } from './provide';
import { buildingAt, isOwnOrigin, NO_SERVER_SESSION, SERVER_PART, TRANSFERRED_SESSION, type RequestBridge } from './server-session';
import { seedSession, session } from './stores';
import { get } from './store';

const ISSUER = 'https://bridge.test/identity-access/apps/app-acme';
const ORIGIN = 'https://app.example.test';
const TOKEN = 'eyJhbGciOiJQUzI1NiJ9.eyJzdWIiOiJ1c3ItYWxpY2UifQ.c2lnbmF0dXJl';
const ALICE: SessionState = { status: 'signed-in', user: { id: 'usr-alice', email: 'alice@acme.test', emailVerified: true }, workspace: { id: 'ws-acme', standing: 'active', role: 'ADMIN', privileges: ['users:write'] } };
const SIGNED_OUT: SessionState = { status: 'signed-out', reason: 'never-signed-in' };
const RULES: BridgeConfig['rules'] = [
	{ match: '/', public: true },
	{ match: '/reports', featureFlag: 'reports', redirectTo: '/' },
	{ match: '/payroll', featureFlag: 'payroll', redirectTo: '/' },
];

@Component({ selector: 'test-page', template: 'page' })
class Page {}

function bridgeFor(state: SessionState, flags: readonly string[] = []): RequestBridge {
	const signedIn = state.status === 'signed-in';
	return {
		session: state,
		[SERVER_PART]: { authorization: signedIn ? `Bearer ${TOKEN}` : null, origin: ORIGIN, base: '/auth', flags: async () => ({ enabled: (key: string) => flags.includes(key) }) },
	};
}

/** The app as it renders one request on the server: Angular's request context holds `{ bridge: res.locals.bridge }`. */
function server(context: unknown, extra: Provider[] = []) {
	const responseInit: { status?: number } = {};
	TestBed.configureTestingModule({
		providers: [
			{ provide: PLATFORM_ID, useValue: 'server' },
			{ provide: REQUEST, useValue: new Request(`${ORIGIN}/`) },
			{ provide: REQUEST_CONTEXT, useValue: context },
			{ provide: RESPONSE_INIT, useValue: responseInit },
			provideRouter(['', 'dashboard', 'reports', 'payroll', 'auth/sign-in', 'auth/:page'].map((path) => ({ path, component: Page }))),
			provideBridge({ issuer: ISSUER, rules: RULES, styles: false }),
			...extra,
		],
	});
	return { router: TestBed.inject(Router), responseInit };
}

afterEach(() => {
	TestBed.resetTestingModule();
	seedSession(null);
});

describe('provideBridge() while the app renders on the server', () => {
	it('sends a signed-out visitor from a protected page to sign in, with the page to come back to', async () => {
		const { router } = server({ bridge: bridgeFor(SIGNED_OUT) });
		await router.navigateByUrl('/dashboard?tab=2');
		expect(router.url).toBe('/auth/sign-in?redirectUri=%2Fdashboard%3Ftab%3D2');
	});

	it('renders a protected page for the signed-in person, and a public page for anyone', async () => {
		const signedIn = server({ bridge: bridgeFor(ALICE) });
		await signedIn.router.navigateByUrl('/dashboard');
		expect(signedIn.router.url).toBe('/dashboard');
		TestBed.resetTestingModule();
		const visitor = server({ bridge: bridgeFor(SIGNED_OUT) });
		await visitor.router.navigateByUrl('/');
		expect(visitor.router.url).toBe('/');
		await visitor.router.navigateByUrl('/auth/sign-in');
		expect(visitor.router.url).toBe('/auth/sign-in');
	});

	it("sends a page to its rule's redirectTo when the person's flag is off, and shows it when on", async () => {
		const { router } = server({ bridge: bridgeFor(ALICE, ['reports']) });
		await router.navigateByUrl('/payroll');
		expect(router.url).toBe('/');
		await router.navigateByUrl('/reports');
		expect(router.url).toBe('/reports');
	});

	it('sends a page with an ended session to sign in', async () => {
		const { router } = server({ bridge: bridgeFor({ status: 'signed-out', reason: 'session-ended' }) });
		await router.navigateByUrl('/dashboard');
		expect(router.url).toMatch(/^\/auth\/sign-in\?redirectUri=/);
	});

	it('puts the session state in TransferState for the browser, and never a token', async () => {
		const { router } = server({ bridge: bridgeFor(ALICE) });
		await router.navigateByUrl('/dashboard');
		const state = TestBed.inject(TransferState);
		expect(state.get(TRANSFERRED_SESSION, null)).toEqual({ session: ALICE, base: '/auth' });
		const json = state.toJson();
		expect(json).not.toContain(TOKEN);
		expect(json).not.toMatch(/Bearer|eyJ/);
	});

	it("transfers the person's role and privileges, and reads a state without them as no role and no privileges", async () => {
		const { role: _role, privileges: _privileges, ...bare } = (ALICE as Extract<SessionState, { status: 'signed-in' }>).workspace!;
		const older = { ...ALICE, workspace: bare } as unknown as SessionState;
		const { router } = server({ bridge: bridgeFor(older) });
		await router.navigateByUrl('/dashboard');
		const sent = TestBed.inject(TransferState).get(TRANSFERRED_SESSION, null);
		expect(sent?.session).toEqual({ ...ALICE, workspace: { id: 'ws-acme', standing: 'active', role: null, privileges: [] } });
	});

	it('refuses to render a request without the session (Q5), and says how to set it up', () => {
		expect(() => server(undefined)).toThrow(NO_SERVER_SESSION);
		TestBed.resetTestingModule();
		expect(() => server({ other: true })).toThrow(/bridgeSession/);
	});

	it('renders as before while a build prerenders (no request)', async () => {
		TestBed.configureTestingModule({
			providers: [
				{ provide: PLATFORM_ID, useValue: 'server' },
				provideRouter([{ path: 'dashboard', component: Page }]),
				provideBridge({ issuer: ISSUER, rules: RULES, styles: false }),
			],
		});
		const router = TestBed.inject(Router);
		await router.navigateByUrl('/dashboard');
		expect(router.url).toBe('/dashboard');
	});
});

describe("the render's calls to the app's own API", () => {
	function http(context: unknown) {
		server(context, [provideHttpClient(), provideHttpClientTesting()]);
		return { client: TestBed.inject(HttpClient), backend: TestBed.inject(HttpTestingController) };
	}

	it("carry the session's bearer to the app's own origin, as a path or a full address", () => {
		const { client, backend } = http({ bridge: bridgeFor(ALICE) });
		client.get('/api/me').subscribe();
		client.get(`${ORIGIN}/api/notes`).subscribe();
		expect(backend.expectOne('/api/me').request.headers.get('authorization')).toBe(`Bearer ${TOKEN}`);
		expect(backend.expectOne(`${ORIGIN}/api/notes`).request.headers.get('authorization')).toBe(`Bearer ${TOKEN}`);
	});

	it('never carry it anywhere else, nor over a bearer the call has, nor without a signed-in person', () => {
		const { client, backend } = http({ bridge: bridgeFor(ALICE) });
		client.get('https://api.other.test/x').subscribe();
		client.get('//api.other.test/y').subscribe();
		client.get('/api/own', { headers: new HttpHeaders({ authorization: 'Bearer mine' }) }).subscribe();
		expect(backend.expectOne('https://api.other.test/x').request.headers.has('authorization')).toBe(false);
		expect(backend.expectOne('//api.other.test/y').request.headers.has('authorization')).toBe(false);
		expect(backend.expectOne('/api/own').request.headers.get('authorization')).toBe('Bearer mine');
		TestBed.resetTestingModule();
		const out = http({ bridge: bridgeFor(SIGNED_OUT) });
		out.client.get('/api/me').subscribe();
		expect(out.backend.expectOne('/api/me').request.headers.has('authorization')).toBe(false);
	});
});

describe('the browser after a server render', () => {
	it('takes its tokens from the server by default, at the base the server named; the app may say otherwise', () => {
		expect(resolveConfig({ issuer: ISSUER }, undefined).serverSession).toBeNull();
		expect(resolveConfig({ issuer: ISSUER, serverSession: true }, undefined).serverSession).toBe('/auth/session');
		expect(resolveConfig({ issuer: ISSUER, serverSession: '/auth/' }, undefined).serverSession).toBe('/auth');
		expect(resolveConfig({ issuer: ISSUER, serverSession: false }, undefined).serverSession).toBeNull();
		expect(() => resolveConfig({ issuer: ISSUER, serverSession: 'auth' }, undefined)).toThrow(/must start with/);
	});

	it("says who the server said is signed in until the page's client knows", () => {
		expect(get(session).status).toBe('loading');
		seedSession(ALICE);
		expect(get(session)).toEqual(ALICE);
		expect(session()).toEqual(ALICE);
		seedSession(null);
		expect(get(session).status).toBe('loading');
	});

	it("knows the app's own origin", () => {
		expect(isOwnOrigin('/api', ORIGIN)).toBe(true);
		expect(isOwnOrigin(`${ORIGIN}/api`, ORIGIN)).toBe(true);
		expect(isOwnOrigin('//evil.test/api', ORIGIN)).toBe(false);
		expect(isOwnOrigin('/\\evil.test', ORIGIN)).toBe(false);
		expect(isOwnOrigin('https://app.example.test.evil.test/api', ORIGIN)).toBe(false);
		expect(isOwnOrigin('http://app.example.test/api', ORIGIN)).toBe(false);
	});

	it("knows Angular's build from a running server, by where the server's code was loaded from", () => {
		expect(buildingAt('file:///work/app/.angular/prerender-root/97969276-ed5d/server.mjs')).toBe(true);
		expect(buildingAt('file:///C:/work/app/.angular/prerender-root/1/chunk-AB.mjs')).toBe(true);
		expect(buildingAt('file:///work/app/dist/app/server/server.mjs')).toBe(false);
		expect(buildingAt('file:///work/app/node_modules/@nebulr-group/bridge-angular/fesm2022/nebulr-group-bridge-angular-server.mjs')).toBe(false);
	});
});
