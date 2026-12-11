/**
 * Plan features, end to end against auth-core's fake issuer: the `entitlements` store and `Entitled` (bridge-svelte's
 * core/billing-ui.test.ts, its entitlements and Entitled parts; EntitledFixture.test.svelte is the host below).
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
import { entitlements } from '../../core/src/entitlements';
import { closeUpgrade } from '../../core/src/upgrade';
import { Entitled } from './entitled.component';

/** bridge-svelte's EntitledFixture.test.svelte. */
@Component({
	imports: [Entitled],
	template: `
		<bridge-entitled [to]="to()" [fallback]="no" [loading]="wait"><p id="yes">yes</p></bridge-entitled>
		<ng-template #no><p id="no">no</p></ng-template>
		<ng-template #wait><p id="wait">wait</p></ng-template>
	`,
})
class EntitledFixture {
	readonly to = input.required<string>();
}

/** The same, with what is inside in an `<ng-template>`: made only while the plan has the feature. */
@Component({
	imports: [Entitled],
	template: `<bridge-entitled [to]="to()" [fallback]="no"><ng-template><p id="yes">yes</p></ng-template></bridge-entitled><ng-template #no><p id="no">no</p></ng-template>`,
})
class LazyFixture {
	readonly to = input.required<string>();
}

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

describe('entitlements', () => {
	it('reads the entitlement flags, fail-closed, and says when it is ready', async () => {
		expect(get(entitlements)).toMatchObject({ ready: false, all: {} });
		expect(get(entitlements).can('analytics')).toBe(false);
		await signedIn({ flags: { 'bridge:billing.entitlement.analytics': true, 'bridge:billing.entitlement.sso': false, analytics: true } });
		const state = get(entitlements);
		expect(state.ready).toBe(true);
		expect(state.can('analytics')).toBe(true);
		expect(state.can('sso')).toBe(false);
		expect(state.can('unknown')).toBe(false);
		expect(state.all).toEqual({ analytics: true, sso: false });
	});

	it('follows a plan change', async () => {
		const { fake, client } = await signedIn({ flags: { 'bridge:billing.entitlement.sso': false } });
		expect(get(entitlements).can('sso')).toBe(false);
		fake.setFlags({ 'bridge-app-active': true, 'bridge:billing.entitlement.sso': true });
		await client.flags.load();
		expect(get(entitlements).can('sso')).toBe(true);
	});
});

describe('Entitled', () => {
	it('renders neither branch until Bridge has answered, then the one that applies', async () => {
		expect(await html(EntitledFixture, { to: 'analytics' })).toContain('id="wait"');
		await signedIn({ flags: { 'bridge:billing.entitlement.analytics': true } });
		const on = await html(EntitledFixture, { to: 'analytics' });
		expect(on).toContain('id="yes"');
		expect(on).not.toContain('id="no"');
		const off = await html(EntitledFixture, { to: 'sso' });
		expect(off).toContain('id="no"');
		expect(off).not.toContain('id="yes"');
	});

	it('makes an <ng-template> inside only while the plan has the feature', async () => {
		expect(await html(LazyFixture, { to: 'analytics' })).not.toContain('id="yes"');
		await signedIn({ flags: { 'bridge:billing.entitlement.analytics': true } });
		expect(await html(LazyFixture, { to: 'analytics' })).toContain('id="yes"');
		const off = await html(LazyFixture, { to: 'sso' });
		expect(off).toContain('id="no"');
		expect(off).not.toContain('id="yes"');
	});
});
