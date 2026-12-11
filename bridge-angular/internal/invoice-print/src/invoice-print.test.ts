/**
 * Invoices, billing details, one invoice's printable details and "Add a card" (TBP-1016), against auth-core's fake issuer
 * with Bridge's invoice and payer-details routes answered here (bridge-svelte's core/invoices-ui.test.ts, its printable details part).
 */
import { afterEach, describe, expect, it } from 'vitest';
import { type Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { memoryStorage } from '@nebulr-group/bridge-auth-core';
import { createFakeIssuer } from '@nebulr-group/bridge-auth-core/testing';
import { render } from '../../../test/render';
import { resetClient, startClient } from '../../core/src/client';
import { resolveConfig } from '../../core/src/config';
import { invoices, payerDetails, type InvoiceBasis, type PayerDetails } from '../../core/src/invoices';
import { billingInvoiceId, parseBillingPage } from '../../core/src/routes';
import { InvoicePrint } from './invoice-print.component';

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

describe('the printable billing details of one invoice', () => {
	it('shows lines, discounts, tax, totals and the buyer, says it is not an invoice, and has Print', async () => {
		const made = await signedIn();
		stop = made.stop;
		const body = await html(InvoicePrint, { id: '64b000000000000000000001' });
		expect(body).toContain('data-bridge-invoice="64b000000000000000000001"');
		expect(body).toContain('Not an invoice: billing details for your records');
		expect(body).toContain('data-bridge-invoice-print');
		expect(body.match(/data-bridge-invoice-line=/g)).toHaveLength(2);
		expect(body).toContain('−€5');
		expect(body).toContain('data-bridge-invoice-deal-discount');
		expect(body).toContain('Tax (25%)');
		expect(body).toContain('€6.25');
		expect(body).toContain('€31.25');
		expect(body).toContain('Acme AB');
		expect(body).toContain('SE556677889901');
	});

	it('is served at <billing base>/invoices/<id>', () => {
		expect(parseBillingPage('invoices/64b000000000000000000001')).toBe('invoice');
		expect(billingInvoiceId('invoices/64b000000000000000000001')).toBe('64b000000000000000000001');
		expect(parseBillingPage('invoice')).toBeNull();
		expect(parseBillingPage('invoices')).toBeNull();
		expect(parseBillingPage('invoices/a/b')).toBeNull();
		expect(parseBillingPage('')).toBe('manage');
		expect(parseBillingPage('plan')).toBe('plan');
	});
});
