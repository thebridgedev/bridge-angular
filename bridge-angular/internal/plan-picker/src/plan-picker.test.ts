/**
 * The plan cards, end to end against auth-core's fake issuer (bridge-svelte's core/billing-ui.test.ts, the PlanPicker
 * cases of its current-plan box part).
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
import { billing, plans } from '../../core/src/stores';
import { PlanPicker } from './plan-picker.component';

const PASSWORD = 'correct horse battery';

async function signedIn(options: { flags?: Record<string, boolean>; facts?: Record<string, unknown>; api?: (url: string) => Response } = {}) {
	const fake = createFakeIssuer();
	fake.addPerson({ email: 'alice@acme.test', password: PASSWORD, workspaces: [{ id: 'ws-acme', name: 'Acme', role: 'OWNER' }] });
	fake.setFlags({ 'bridge-app-active': true, 'bridge-billing-manage': true, ...options.flags });
	fake.setFacts({ plan: { key: 'free', name: 'Free' }, status: 'active', access: 'ok', ...options.facts });
	const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
		const url = new Request(input, init).url;
		return fake.fetch(input, init);
	}) as typeof fetch;
	const client = startClient(resolveConfig({ issuer: fake.issuer, }, undefined), {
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

const PRO = { key: 'pro', name: 'Pro', free: false, prices: [{ currency: 'usd', interval: 'month', amount: 2900 }], features: [], limits: {}, archived: false, description: null, trial: null };
const FREE = { key: 'free', name: 'Free', free: true, prices: [], features: [], limits: {}, archived: false, description: null, trial: null };
const MEGA = { key: 'mega', name: 'Mega', free: false, prices: [{ currency: 'usd', interval: 'month', amount: 9900 }], features: [], limits: {}, archived: false, description: null, trial: null };

async function shown(facts: Record<string, unknown>) {
	const made = await signedIn({ facts: { plan: { key: 'pro', name: 'Pro' }, status: 'active', access: 'ok', periodEnd: '2026-12-24T00:00:00.000Z', ...facts } });
	made.fake.setPlans([FREE, PRO, MEGA]);
	const stops = [billing.subscribe(() => undefined), plans.subscribe(() => undefined)];
	await flush();
	await billing.refresh();
	await plans.refresh();
	return { ...made, stop: () => stops.forEach((stop) => stop()) };
}

afterEach(() => {
	resetClient();
	closeUpgrade();
});

describe('the plan cards', () => {
	it('a workspace made past the free plans or trials per person: says so, offers only paid plans, and no trial', async () => {
		const { stop } = await shown({ plan: null, status: 'none', access: 'needs_plan', freeUsed: true });
		const body = await html(PlanPicker, {});
		expect(body).toContain("You've already used your free plan. Choose a plan for this workspace.");
		expect(body).not.toContain('data-plan="free"');
		expect(body).toContain('data-plan="pro"');
		expect(body).not.toContain('data-trial="true"');
		stop();
	});

	it('without it, the free plan is offered and no such line is shown', async () => {
		const { stop } = await shown({ plan: null, status: 'none', access: 'needs_plan' });
		const body = await html(PlanPicker, {});
		expect(body).toContain('data-plan="free"');
		expect(body).not.toContain('data-bridge-plan-free-used');
		stop();
	});

	it('marks the plan a downgrade is for with the day it starts', async () => {
		const { stop } = await shown({ waiting: { plan: 'free', waitsFor: 'period_end', at: '2026-12-24T00:00:00.000Z' } });
		const body = await html(PlanPicker, {});
		expect(body).toContain('data-bridge-plan-scheduled-flag');
		expect(body).toMatch(/Starts [A-Za-z]{3} 24, 2026/);
		expect(body).toContain('Scheduled');
		stop();
	});
});
