/**
 * Invoices, billing details, one invoice's printable details and "Add a card" (TBP-1016), against auth-core's fake issuer
 * with Bridge's invoice and payer-details routes answered here (bridge-svelte's core/invoices-ui.test.ts, its BillingDetails part).
 */
import { afterEach, describe, expect, it } from 'vitest';
import { type Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { memoryStorage } from '@nebulr-group/bridge-auth-core';
import { createFakeIssuer } from '@nebulr-group/bridge-auth-core/testing';
import { render } from '../../../test/render';
import { resetClient, startClient } from '../../core/src/client';
import { resolveConfig } from '../../core/src/config';
import { invoices, payerDetails, updatePayer, type InvoiceBasis, type PayerDetails } from '../../core/src/invoices';
import { BillingDetails } from './billing-details.component';

const PASSWORD = 'correct horse battery';

const basis = (over: Partial<InvoiceBasis> = {}): InvoiceBasis => ({
	id: '64b000000000000000000001',
	period: { start: '2026-11-01T00:00:00.000Z', end: '2026-12-01T00:00:00.000Z' },
	plan: 'pro',
	currency: 'eur',
	lines: [
		{ kind: 'plan', key: 'pro', name: 'Pro', quantity: 1, listAmount: 2900, amount: 2400, discount: { percentOff: null, amountOff: 500 } },
		{ kind: 'usage', key: 'exports', name: 'Exports', quantity: 3, listAmount: 300, amount: 300 },
	],
	dealDiscount: 200,
	tax: { basisPoints: 2500, amount: 625 },
	subtotal: 2500,
	total: 3125,
	buyer: { name: 'Acme AB', address: 'Storgatan 1\n111 22 Stockholm', taxId: 'SE556677889901', invoiceEmail: 'ap@acme.test', country: 'SE' },
	collection: 'invoice',
	daysUntilDue: 30,
	status: 'open',
	final: false,
	issuer: null,
	issued: null,
	paidAt: null,
	...over,
});

const DETAILS: PayerDetails = { email: 'alice@acme.test', name: 'Acme AB', country: 'SE', trials: [], address: 'Storgatan 1', taxId: 'SE556677889901', invoiceEmail: 'ap@acme.test', deal: null, paysBy: { method: 'card', cardAddedAt: '2026-11-01T00:00:00.000Z' } };

interface Api {
	list: InvoiceBasis[] | number;
	details: PayerDetails | number;
	patched: unknown[];
	cardSetups: unknown[];
}

async function signedIn(options: { manage?: boolean; list?: InvoiceBasis[] | number; details?: PayerDetails | number } = {}) {
	const fake = createFakeIssuer();
	fake.addPerson({ email: 'alice@acme.test', password: PASSWORD, workspaces: [{ id: 'ws-acme', name: 'Acme', role: 'OWNER' }] });
	fake.setFlags({ 'bridge-app-active': true, 'bridge-billing-manage': options.manage ?? true });
	fake.setFacts({ plan: { key: 'pro', name: 'Pro' }, status: 'active', access: 'ok' });
	const api: Api = { list: options.list ?? [basis()], details: options.details ?? DETAILS, patched: [], cardSetups: [] };
	const answer = (value: unknown) => (typeof value === 'number' ? Response.json({ message: 'Forbidden' }, { status: value }) : Response.json(value));
	const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
		const request = new Request(input, init);
		const path = new URL(request.url).pathname;
		if (path === '/v2/billing/invoices' && request.method === 'GET') return answer(api.list);
		const one = path.match(/^\/v2\/billing\/invoices\/([^/]+)$/);
		if (one && request.method === 'GET') {
			const found = Array.isArray(api.list) ? api.list.find((each) => each.id === one[1]) : undefined;
			return found ? Response.json(found) : Response.json({ message: 'Not found' }, { status: 404 });
		}
		if (path === '/v2/billing/payer/details' && request.method === 'GET') return answer(api.details);
		if (path === '/v2/billing/payer' && request.method === 'PATCH') {
			const change = (await request.json()) as Partial<PayerDetails>;
			api.patched.push(change);
			if (typeof api.details !== 'number') api.details = { ...api.details, ...change };
			return answer(api.details);
		}
		if (path === '/v2/billing/payer/card-setup' && request.method === 'POST') {
			api.cardSetups.push(await request.json());
			return Response.json({ url: 'https://checkout.stripe.test/setup/cs_1' });
		}
		return fake.fetch(input, init);
	}) as typeof fetch;
	const client = startClient(resolveConfig({ issuer: fake.issuer }, undefined), {
		fetch: fetchFn,
		storage: memoryStorage(),
		autoRefresh: false,
		locks: null,
		tabChannel: null,
		live: false,
	});
	await client.signIn.start({ email: 'alice@acme.test', password: PASSWORD });
	await client.flags.load();
	const stops = [invoices.subscribe(() => undefined), payerDetails.subscribe(() => undefined)];
	await flush();
	await Promise.all([invoices.refresh(), payerDetails.refresh()]);
	return { fake, client, api, stop: () => stops.forEach((stop) => stop()) };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 20));
/** bridge-svelte's `render(Component, { props }).body`: made anew in a fresh TestBed, settled, and read. */
const rendered = async (component: Type<unknown>, props: Record<string, unknown> = {}) => {
	TestBed.resetTestingModule();
	return render(component, { props });
};
const html = async (component: Type<unknown>, props: Record<string, unknown> = {}): Promise<string> => (await rendered(component, props)).body;

let stop: (() => void) | undefined;
afterEach(() => {
	stop?.();
	stop = undefined;
	resetClient();
});

/** The company name's field: bridge-svelte's server HTML writes its value as an attribute; here it is the field's value. */
const nameField = (element: HTMLElement) => element.querySelector<HTMLInputElement>('input[data-bridge-billing-details-name]');

describe('BillingDetails', () => {
	it('is read-only without the billingManage flag', async () => {
		const made = await signedIn({ manage: false });
		stop = made.stop;
		const body = await html(BillingDetails);
		expect(body).toContain('data-bridge-billing-details-readonly');
		expect(body).toContain('Acme AB');
		expect(body).toContain('SE556677889901');
		expect(body).not.toContain('data-bridge-billing-details-save');
		expect(body).not.toContain('<input');
		expect(body).toContain('Changes apply from the next invoice.');
	});

	it('is a form with Save for a person with the flag, and saving sends the change and reads the details again', async () => {
		const made = await signedIn();
		stop = made.stop;
		const first = await rendered(BillingDetails);
		expect(first.body).toContain('data-bridge-billing-details-form');
		expect(first.body).toContain('data-bridge-billing-details-save');
		expect(nameField(first.element)?.value).toBe('Acme AB');
		const next = await updatePayer({ name: 'Acme Holding AB', invoiceEmail: 'billing@acme.test' });
		expect(made.api.patched).toEqual([{ name: 'Acme Holding AB', invoiceEmail: 'billing@acme.test' }]);
		expect(next.name).toBe('Acme Holding AB');
		await payerDetails.refresh();
		expect(nameField((await rendered(BillingDetails)).element)?.value).toBe('Acme Holding AB');
	});

	it('says who emails invoices: the payment provider, or the app from its own system', async () => {
		let made = await signedIn({ list: [basis({ issuer: 'stripe' })] });
		expect(await html(BillingDetails)).toContain('Your invoices are emailed by the payment provider to the invoice email');
		made.stop();
		resetClient();
		made = await signedIn({ list: [basis({ issuer: null })] });
		stop = made.stop;
		expect(await html(BillingDetails, { appName: 'Acme Tickets' })).toContain('Invoices are sent by Acme Tickets from its own system');
	});
});
