/**
 * The profile components, rendered once the signed-in person's profile has loaded: `<bridge-my-profile>` shows the app's
 * fields and the language picker, in the person's own language. (bridge-svelte's profile/render.test.ts; its
 * `<ProfileName>` part is the profile-name entry's.)
 */
import { afterEach, describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { memoryStorage } from '@nebulr-group/bridge-auth-core';
import { createFakeIssuer } from '@nebulr-group/bridge-auth-core/testing';
import { get, me, resetClient, resolveConfig, setUserLocale, startClient } from '@nebulr-group/bridge-angular/internal/core';
import { render } from '../../../test/render';
import { MyProfile } from './my-profile.component';

const PASSWORD = 'correct horse battery';
let stop: (() => void) | null = null;

/** Signed in, with `me` loaded and kept loaded while the test renders. */
async function signedIn(person: Record<string, unknown>) {
	const fake = createFakeIssuer();
	fake.addPerson({ email: 'anna@acme-demo.test', password: PASSWORD, workspaces: [{ id: 'ws-acme', name: 'Acme' }], ...person } as never);
	const client = startClient(resolveConfig({ issuer: fake.issuer }, undefined), { fetch: fake.fetch, storage: memoryStorage(), autoRefresh: false, locks: null, tabChannel: null, live: false });
	await client.signIn.start({ email: 'anna@acme-demo.test', password: PASSWORD });
	stop = me.subscribe(() => undefined);
	for (let i = 0; i < 50 && get(me).value === null; i++) await new Promise((resolve) => setTimeout(resolve, 10));
	expect(get(me).value).not.toBeNull();
	return fake;
}

async function html(props: Record<string, unknown> = {}): Promise<string> {
	TestBed.resetTestingModule();
	return (await render(MyProfile, { props })).body;
}

afterEach(() => {
	stop?.();
	stop = null;
	resetClient();
	setUserLocale(null);
});

describe('<MyProfile>', () => {
	it("shows the names, the app's fields and the 12 languages, in the person's own language", async () => {
		await signedIn({ firstName: 'Anna', language: 'sv', customFields: [{ label: 'jobTitle', userLabel: 'Job title', type: 'text', value: 'Engineer' }] });
		const body = await html();
		expect(body).toContain('Min profil');
		expect(body).toContain('Uppgifter');
		expect(body).toMatch(/data-bridge-profile-field="jobTitle"[\s\S]*Job title/);
		expect(body).toContain('id="bridge-profile-first-name"');
		expect((body.match(/<option value="[a-z]{2}"/g) ?? []).length).toBe(12);
		expect(body).toContain('Säkerhetsinställningar');
	});

	it('a field the app keeps read-only shows read-only; the others as inputs of their type, numbers with the number keypad', async () => {
		await signedIn({
			customFields: [
				{ label: 'employeeId', userLabel: 'Employee number', type: 'integer', value: '42', editable: true },
				{ label: 'costCentre', userLabel: 'Cost centre', type: 'text', value: 'CC-1', editable: false },
			],
		});
		const body = await html();
		// A whole-number field takes only digits, with the number keypad and no browser spinner (TBP-1085).
		expect(body).toMatch(/data-bridge-profile-field="employeeId" data-bridge-profile-field-editable="true"[\s\S]*?inputmode="numeric"/);
		expect(body).toMatch(/data-bridge-profile-field="employeeId"[\s\S]*?data-bridge-numbers-only="integer"/);
		expect(body).not.toContain('type="number"');
		expect(body).toMatch(/data-bridge-profile-field="costCentre" data-bridge-profile-field-editable="false"[\s\S]*?readonly/);
		expect(body).not.toContain('data-bridge-profile-field-error');
	});

	it('an app that collects no names shows no name field', async () => {
		await signedIn({ firstName: 'Anna' });
		const body = await html({ names: false });
		expect(body).not.toContain('bridge-profile-first-name');
		expect(body).toContain('My profile');
	});

	it('a number field keeps only digits as they are typed (use:numbersOnly)', async () => {
		await signedIn({ customFields: [{ label: 'employeeId', userLabel: 'Employee number', type: 'integer', value: '42', editable: true }] });
		TestBed.resetTestingModule();
		const { element } = await render(MyProfile);
		const field = element.querySelector('[data-bridge-numbers-only="integer"]') as HTMLInputElement;
		field.value = '4a2b';
		field.dispatchEvent(new Event('input', { bubbles: true }));
		expect(field.value).toBe('42');
	});
});
