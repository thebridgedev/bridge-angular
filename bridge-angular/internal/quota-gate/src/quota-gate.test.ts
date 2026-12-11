/**
 * Plan limits, end to end against auth-core's fake issuer: `useQuota` and `QuotaGate` (bridge-svelte's
 * core/billing-ui.test.ts, its useQuota and QuotaGate parts; QuotaGateFixture.test.svelte is the host below).
 */
import { afterEach, describe, expect, it } from 'vitest';
import { Component, input, type Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { memoryStorage } from '@nebulr-group/bridge-auth-core';
import { createFakeIssuer } from '@nebulr-group/bridge-auth-core/testing';
import { render } from '../../../test/render';
import { get } from '../../core/src/store';
import { resetClient, startClient } from '../../core/src/client';
import { resolveConfig } from '../../core/src/config';
import { useQuota } from '../../core/src/quota';
import { closeUpgrade } from '../../core/src/upgrade';
import { QuotaGate } from './quota-gate.component';

/** bridge-svelte's QuotaGateFixture.test.svelte. */
@Component({
	imports: [QuotaGate],
	template: `
		@if (custom()) {
			<bridge-quota-gate [metric]="metric()" [atLimit]="mine"><button id="go">Go</button></bridge-quota-gate>
		} @else {
			<bridge-quota-gate [metric]="metric()"><button id="go">Go</button></bridge-quota-gate>
		}
		<ng-template #mine let-quota><em id="mine">{{ quota.used }} of {{ quota.limit }} used</em></ng-template>
	`,
})
class QuotaGateFixture {
	readonly metric = input.required<string>();
	readonly custom = input(false);
}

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

describe('useQuota', () => {
	it('is loading, then the numbers, and moves when the quota is read again', async () => {
		const { fake, client } = await signedIn();
		fake.setQuota('tickets', read(8, 10));
		const tickets = useQuota('tickets');
		expect(tickets.loading).toBe(true);
		expect(tickets.used).toBeNull();
		await client.quotas.read('tickets');
		expect(tickets).toMatchObject({ loading: false, unlimited: false, used: 8, limit: 10, remaining: 2, kind: 'counter', warningLevel: 'approaching' });
		expect(tickets.snapshot?.policy).toBe('hard');
		expect(get(tickets)).toMatchObject({ used: 8, limit: 10, state: 'near' });
		fake.setQuota('tickets', read(10, 10, { kind: 'gauge' }));
		await client.quotas.refresh();
		expect(tickets).toMatchObject({ used: 10, kind: 'gauge' });
		expect(get(tickets)).toMatchObject({ used: 10, ratio: 1, state: 'over' });
	});

	it('says unlimited for a metric the plan sets no limit on, and asks once', async () => {
		const { fake } = await signedIn();
		fake.setQuota('seats', null);
		const seats = useQuota(() => 'seats');
		expect(seats.loading).toBe(true);
		await flush();
		expect(seats).toMatchObject({ loading: false, unlimited: true, used: null, limit: null });
		expect(get(seats)).toBeNull();
		void seats.unlimited;
		void seats.unlimited;
		await flush();
		expect(fake.quotaReads.filter((m) => m === 'seats')).toHaveLength(1);
	});

	it('is loading before there is a client, never a zero', () => {
		const tickets = useQuota('tickets');
		expect(tickets).toMatchObject({ loading: true, unlimited: false, used: null, limit: null });
		expect(get(tickets)).toBeNull();
	});
});

describe('QuotaGate', () => {
	const disabled = (body: string) => /<fieldset[^>]*disabled/.test(body);

	it('disables its children at a hard limit and offers the upgrade', async () => {
		const { fake, client } = await signedIn();
		fake.setQuota('tickets', read(3, 3));
		await client.quotas.read('tickets');
		const body = await html(QuotaGateFixture, { metric: 'tickets' });
		expect(disabled(body)).toBe(true);
		expect(body).toContain('data-state="at-limit"');
		expect(body).toContain('all 3 tickets on your plan.');
		expect(body).toContain('href="/subscription"');
		expect(await html(QuotaGateFixture, { metric: 'tickets', custom: true })).toContain('3 of 3 used');
	});

	it('never disables on "do not know yet", no limit, a metered limit, or room left', async () => {
		const { fake, client } = await signedIn();
		expect(disabled(await html(QuotaGateFixture, { metric: 'tickets' }))).toBe(false);
		expect(await html(QuotaGateFixture, { metric: 'tickets' })).toContain('data-state="loading"');
		fake.setQuota('tickets', read(1, 3));
		fake.setQuota('seats', null);
		fake.setQuota('exports', read(9, 5, { policy: 'metered' }));
		await Promise.all(['tickets', 'seats', 'exports'].map((m) => client.quotas.read(m)));
		expect(await html(QuotaGateFixture, { metric: 'tickets' })).toContain('data-state="available"');
		expect(await html(QuotaGateFixture, { metric: 'seats' })).toContain('data-state="unlimited"');
		expect(await html(QuotaGateFixture, { metric: 'exports' })).toContain('data-state="metered"');
		for (const metric of ['tickets', 'seats', 'exports']) expect(disabled(await html(QuotaGateFixture, { metric }))).toBe(false);
	});
});
