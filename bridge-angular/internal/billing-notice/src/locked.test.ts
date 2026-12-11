/**
 * bridge-svelte core/billing-ui.test.ts, "a workspace locked for payment while a page is open": the route rules keep the
 * page under the lock screen; the paywall is only for a workspace with no plan. The rules run in provideBridge()'s guard
 * (`decideNavigation`), called here as bridge-svelte's tests call the root layout's load.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { memoryStorage } from '@nebulr-group/bridge-auth-core';
import { createFakeIssuer } from '@nebulr-group/bridge-auth-core/testing';
import { bridgeBootstrap } from '../../../test/bootstrap';
import { render } from '../../../test/render';
import { resetClient, startClient } from '../../core/src/client';
import { resolveConfig } from '../../core/src/config';
import { billingGate } from '../../core/src/billing-gate';
import { closeUpgrade } from '../../core/src/upgrade';
import { get } from '../../core/src/store';
import { BillingNotice } from './billing-notice.component';

const PASSWORD = 'correct horse battery';
const API = 'https://api.example.test';

async function signedIn(options: { flags?: Record<string, boolean>; facts?: Record<string, unknown>; api?: (url: string) => Response } = {}) {
	const fake = createFakeIssuer();
	fake.addPerson({ email: 'alice@acme.test', password: PASSWORD, workspaces: [{ id: 'ws-acme', name: 'Acme', role: 'OWNER' }] });
	fake.setFlags({ 'bridge-app-active': true, 'bridge-billing-manage': true, ...options.flags });
	fake.setFacts({ plan: { key: 'free', name: 'Free' }, status: 'active', access: 'ok', ...options.facts });
	const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
		const url = new Request(input, init).url;
		return options.api !== undefined && url.startsWith(API) ? options.api(url) : fake.fetch(input, init);
	}) as typeof fetch;
	const client = startClient(resolveConfig({ issuer: fake.issuer, tokenOrigins: [API] }, undefined), {
		fetch: fetchFn,
		storage: memoryStorage(),
		autoRefresh: false,
		locks: null,
		tabChannel: null,
		live: false,
	});
	await client.signIn.start({ email: 'alice@acme.test', password: PASSWORD });
	await client.flags.load();
	return { fake, client };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 20));

afterEach(() => {
	resetClient();
	closeUpgrade();
});

describe('a workspace locked for payment while a page is open', () => {
	const event = (path: string) => ({ url: new URL(`http://localhost${path}`), params: {}, route: { id: '/r1' }, depends: () => undefined });
	async function outcome(load: ReturnType<typeof bridgeBootstrap>, path: string): Promise<string> {
		try {
			await load(event(path));
			return 'allow';
		} catch (thrown) {
			const t = thrown as { status?: number; location?: string };
			return t.location !== undefined ? `${t.status} ${t.location}` : `${t.status}`;
		}
	}
	async function withWindow<T>(work: () => Promise<T>): Promise<T> {
		(globalThis as { window?: unknown }).window = { location: { hash: '' } };
		try {
			return await work();
		} finally {
			delete (globalThis as { window?: unknown }).window;
		}
	}

	it('keeps the page and covers it with the lock screen, as 0.9 does: the paywall is only for a workspace with no plan', async () => {
		await withWindow(async () => {
			const { fake, client } = await signedIn();
			const load = bridgeBootstrap({ issuer: fake.issuer, tokenOrigins: [API] });
			expect(await outcome(load, '/r1')).toBe('allow');
			// The lock: Bridge's facts say blocked and the app's active flag turns off. The flag results arrive first,
			// before the lock held for the page is read again, and the guard runs on the open page.
			fake.setFacts({ plan: { key: 'free', name: 'Free' }, status: 'past_due', access: 'blocked' });
			fake.setFlags({ 'bridge-app-active': false, 'bridge-billing-manage': true });
			await client.flags.load();
			expect(get(billingGate).locked).toBe(false);
			expect(await outcome(load, '/r1')).toBe('allow');
			// The lock takes back every token: the next call renews, and the lock is read again.
			fake.refuseTokensSoFar();
			await client.billing.state();
			await flush();
			expect(get(billingGate).locked).toBe(true);
			expect((await render(BillingNotice, { props: { mode: 'hard' } })).body).toContain('data-bridge-billing-lockscreen');
			// Still on the page after the lock is known; once lifted the flag turns on and the page goes on as before.
			expect(await outcome(load, '/r1')).toBe('allow');
		});
	});

	it('keeps the page when the lock is lifted but the app\'s active flag still reads off for a moment: the paywall is for a workspace with no plan', async () => {
		await withWindow(async () => {
			const { fake, client } = await signedIn();
			const load = bridgeBootstrap({ issuer: fake.issuer, tokenOrigins: [API] });
			expect(await outcome(load, '/r1')).toBe('allow');
			fake.setFacts({ plan: { key: 'free', name: 'Free' }, status: 'past_due', access: 'blocked' });
			fake.setFlags({ 'bridge-app-active': false, 'bridge-billing-manage': true });
			await client.flags.load();
			expect(await outcome(load, '/r1')).toBe('allow');
			// The lock is lifted: Bridge's billing says the workspace is fine, while the flag result held for the page
			// (a copy of Bridge's facts that is a pull behind) still says off. The page must not go to the paywall.
			fake.setFacts({ plan: { key: 'free', name: 'Free' }, status: 'active', access: 'ok' });
			expect(get(client.flags.status)).toBe('ready');
			expect(await outcome(load, '/r1')).toBe('allow');
		});
	});

	it('still sends a workspace with no plan to the paywall', async () => {
		await withWindow(async () => {
			const { fake } = await signedIn({ flags: { 'bridge-app-active': false }, facts: { plan: null, status: 'none', access: 'needs_plan' } });
			const load = bridgeBootstrap({ issuer: fake.issuer, tokenOrigins: [API] });
			expect(await outcome(load, '/r1')).toBe('307 /subscription/plan?redirectUri=%2Fr1');
		});
	});
});

