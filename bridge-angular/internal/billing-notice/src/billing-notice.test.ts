/**
 * The billing lock and the 402s, end to end against auth-core's fake issuer (bridge-svelte's core/billing-ui.test.ts,
 * its lock, 402 and TBP-1165 parts).
 */
import { afterEach, describe, expect, it } from 'vitest';
import { type Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { memoryStorage } from '@nebulr-group/bridge-auth-core';
import { createFakeIssuer } from '@nebulr-group/bridge-auth-core/testing';
import { render } from '../../../test/render';
import { resetClient, startClient } from '../../core/src/client';
import { resolveConfig } from '../../core/src/config';
import { get } from '../../core/src/store';
import { billingGate } from '../../core/src/billing-gate';
import { bridgeFetch } from '../../core/src/fetch';
import { closeUpgrade, onBridgeQuotaExceeded, parseQuotaRefusal, upgradeRequest, type BridgeQuotaRefusal } from '../../core/src/upgrade';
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
/** bridge-svelte's `render(Component, { props }).body`: made anew in a fresh TestBed, settled, and read. */
const html = async (component: Type<unknown>, props: Record<string, unknown> = {}): Promise<string> => {
	TestBed.resetTestingModule();
	return (await render(component, { props })).body;
};

afterEach(() => {
	resetClient();
	closeUpgrade();
});

describe('the billing lock', () => {
	const locked = { status: 'past_due', access: 'blocked', locked: true };

	it('shows to the person, as a banner or a blocking screen', async () => {
		await signedIn({ facts: locked });
		await flush();
		expect(get(billingGate)).toMatchObject({ locked: true, severity: 'locked' });
		const banner = await html(BillingNotice, {});
		expect(banner).toContain('data-kind="blocked"');
		expect(banner).toContain('Access locked');
		expect(banner).not.toContain('data-bridge-billing-lockscreen');
		const screen = await html(BillingNotice, { mode: 'hard' });
		expect(screen).toContain('data-bridge-billing-lockscreen');
		expect(screen).toContain('role="alertdialog"');
	});

	it('shows at once when your API refuses a write because of the lock, and opens no dialog', async () => {
		const { client } = await signedIn({
			api: () => Response.json({ code: 'BILLING_GATE_ENGAGED', reason: 'billing_locked', billing: { status: 'past_due', gateEngaged: true } }, { status: 402 }),
		});
		await flush();
		expect(get(billingGate).locked).toBe(false);
		const response = await bridgeFetch(`${API}/tickets`, { method: 'POST' });
		expect(response.status).toBe(402);
		expect(client.isLocked()).toBe(true);
		expect(get(billingGate)).toMatchObject({ locked: true, recoveryUrl: '/subscription' });
		expect(get(upgradeRequest)).toBeNull();
		expect(await html(BillingNotice, { mode: 'hard' })).toContain('data-bridge-billing-lockscreen');
	});
});

describe('a 402 at a plan limit', () => {
	const limit = { statusCode: 402, code: 'QUOTA_EXCEEDED', message: 'Over', metric: 'tickets', used: 3, limit: 3, fix: '/subscription' };

	it('opens the upgrade dialog and tells the listeners, who can stop listening', async () => {
		await signedIn({ api: () => Response.json(limit, { status: 402 }) });
		const heard: BridgeQuotaRefusal[] = [];
		const stop = onBridgeQuotaExceeded((refusal) => heard.push(refusal));
		onBridgeQuotaExceeded(() => {
			throw new Error('a broken listener');
		});
		await bridgeFetch(`${API}/tickets`, { method: 'POST' });
		expect(get(upgradeRequest)).toMatchObject({ kind: 'limit', metric: 'tickets', used: 3, limit: 3, upgradeHref: '/subscription' });
		expect(heard).toEqual([{ metric: 'tickets', used: 3, limit: 3, fix: '/subscription', message: 'Over', url: `${API}/tickets` }]);
		stop();
		await bridgeFetch(`${API}/tickets`, { method: 'POST' });
		expect(heard).toHaveLength(1);
	});

	it('is not a refusal when it is a missing plan feature, a declined card or not a 402 body', () => {
		expect(parseQuotaRefusal({ code: 'FEATURE_NOT_IN_PLAN', flag: 'reports' })).toBeNull();
		expect(parseQuotaRefusal({ code: 'CARD_DECLINED' })).toBeNull();
		expect(parseQuotaRefusal('nope')).toBeNull();
		expect(parseQuotaRefusal({ type: 'urn:bridge:problem:limit-reached', metric: 'seats', limit: 5, used: 5 })).toMatchObject({ metric: 'seats', fix: null });
	});
});

describe('a write refused while the workspace waits to be deleted (TBP-1165)', () => {
	it('shows a notice pointing to Restore, and leaves the response as it came; a suspended workspace shows none', async () => {
		const { notice, clearNotice } = await import('../../core/src/notice');
		const problem = (standing: string) => Response.json({ type: 'urn:bridge:problem:workspace-not-active', title: 'Workspace not active', status: 403, standing }, { status: 403 });
		let standing = 'suspended';
		await signedIn({ api: () => problem(standing) });
		expect((await bridgeFetch(`${API}/tickets`, { method: 'POST' })).status).toBe(403);
		expect(get(notice)).toBeNull();
		standing = 'deletion_scheduled';
		expect((await bridgeFetch(`${API}/tickets`, { method: 'POST' })).status).toBe(403);
		expect(get(notice)?.text).toBe('This workspace is scheduled for deletion, so it can only be read. Restore it to make changes.');
		clearNotice();
	});
});
