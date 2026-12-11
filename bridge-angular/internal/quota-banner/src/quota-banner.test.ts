/**
 * Plan limits in a banner, end to end against auth-core's fake issuer (bridge-svelte's core/billing-ui.test.ts, its
 * QuotaBanner part).
 */
import { afterEach, describe, expect, it } from 'vitest';
import { type Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { memoryStorage } from '@nebulr-group/bridge-auth-core';
import { createFakeIssuer } from '@nebulr-group/bridge-auth-core/testing';
import { render } from '../../../test/render';
import { resetClient, startClient } from '../../core/src/client';
import { resolveConfig } from '../../core/src/config';
import { closeUpgrade } from '../../core/src/upgrade';
import { quotaBannerCopy, quotaBannerState } from '../../core/src/quota-copy';
import { QuotaBanner } from './quota-banner.component';

const PASSWORD = 'correct horse battery';
const API = 'https://api.example.test';
const read = (used: number, limit: number, extra: object = {}) => ({ used, limit, remaining: Math.max(0, limit - used), policy: 'hard', ...extra });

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

describe('QuotaBanner', () => {
	it('shows from 80%, the limit reached, and the overage of a metered limit; nothing below', async () => {
		const { fake, client } = await signedIn();
		fake.setQuota('low', read(1, 10));
		fake.setQuota('near', read(8, 10));
		fake.setQuota('edge', read(10, 10));
		fake.setQuota('over', read(12, 10));
		fake.setQuota('metered', read(12, 10, { policy: 'metered', overageEstimate: 2, currency: 'usd' }));
		await Promise.all(['low', 'near', 'edge', 'over', 'metered'].map((m) => client.quotas.read(m)));
		expect(await html(QuotaBanner, { metric: 'low' })).not.toContain('data-bridge-quota-banner');
		expect(await html(QuotaBanner, { metric: 'unasked' })).not.toContain('data-bridge-quota-banner');
		const near = await html(QuotaBanner, { metric: 'near', label: 'Tickets' });
		expect(near).toContain('data-state="approaching"');
		expect(near).toContain('Tickets approaching cap');
		expect(near).toContain('Upgrade</a>');
		expect(await html(QuotaBanner, { metric: 'edge' })).toContain('data-state="reached"');
		expect(await html(QuotaBanner, { metric: 'over' })).toContain('data-state="over"');
		const metered = await html(QuotaBanner, { metric: 'metered' });
		expect(metered).toContain('data-state="metered"');
		expect(metered).toContain('2 over your 10 included');
	});

	it('tells a person who may not manage billing to ask the owner, without an upgrade link', async () => {
		const { fake, client } = await signedIn({ flags: { 'bridge-billing-manage': false } });
		fake.setQuota('edge', read(10, 10));
		await client.quotas.read('edge');
		const body = await html(QuotaBanner, { metric: 'edge' });
		expect(body).toContain('Contact your workspace owner.');
		expect(body).not.toContain('data-bridge-quota-banner-cta');
	});

	it('decides from the numbers when the server sent no warning level', () => {
		const snap = (used: number) => ({ metric: 'm', used, limit: 100, remaining: 100 - used, percent_used: used / 100, policy: 'hard' as const, warningLevel: null, label: 'm' });
		expect(quotaBannerState(snap(79))).toBe('hidden');
		expect(quotaBannerState(snap(80))).toBe('approaching');
		expect(quotaBannerState(snap(95))).toBe('critical');
		expect(quotaBannerState(snap(100))).toBe('reached');
		expect(quotaBannerState(snap(101))).toBe('over');
		expect(quotaBannerCopy(snap(96), false, 'Seats').body).toBe('Your workspace is approaching its Seats cap. Contact your workspace owner.');
		expect(quotaBannerState(undefined)).toBe('hidden');
	});
});
