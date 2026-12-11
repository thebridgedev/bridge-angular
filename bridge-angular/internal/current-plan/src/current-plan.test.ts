/**
 * The current-plan box, end to end against auth-core's fake issuer (bridge-svelte's core/billing-ui.test.ts, its
 * current-plan box part).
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
import { PlanPicker } from '@nebulr-group/bridge-angular/internal/plan-picker';
import { CurrentPlan } from './current-plan.component';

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

describe('the current-plan box', () => {
	it('says a downgrade waits for the end of the period, in the box, and offers to keep the plan', async () => {
		const { stop } = await shown({ waiting: { plan: 'free', waitsFor: 'period_end', at: '2026-12-24T00:00:00.000Z' } });
		const body = await html(CurrentPlan, {});
		expect(body).toContain('data-bridge-billing-scheduled');
		expect(body).toMatch(/Pro until [A-Za-z]{3} 24, 2026, then Free/);
		expect(body).not.toContain('Renews');
		expect(body).toContain('data-bridge-billing-keep');
		expect(body).toContain('Keep Pro');
		stop();
	});

	it('says a plan renews when nothing waits, and offers no keep button', async () => {
		const { stop } = await shown({ waiting: null });
		const body = await html(CurrentPlan, {});
		expect(body).toContain('Renews');
		expect(body).not.toContain('data-bridge-billing-keep');
		stop();
	});

	it('shows an upgrade being confirmed in the box, not as a message that goes away, and the downgrade on the card of the plan it is for', async () => {
		const { stop } = await shown({ waiting: { plan: 'mega', waitsFor: 'payment', at: null } });
		const body = await html(CurrentPlan, {});
		expect(body).toContain('data-bridge-billing-upgrade');
		expect(body).toContain('data-state="confirming"');
		expect(body).toContain('Upgrading to Mega');
		expect(await html(PlanPicker, {})).toContain('data-upgrading="true"');
		stop();
	});

	it('says a payment that did not go through, with one button to update the card', async () => {
		const { stop } = await shown({ status: 'past_due', access: 'payment_due', waiting: { plan: 'mega', waitsFor: 'payment', at: null } });
		const body = await html(CurrentPlan, {});
		expect(body).toContain('data-state="failed"');
		expect(body).toContain('did not go through');
		expect(body).toContain('Update card');
		stop();
	});
});
