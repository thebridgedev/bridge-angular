import { afterEach, describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { memoryStorage } from '@nebulr-group/bridge-auth-core';
import { createFakeIssuer } from '@nebulr-group/bridge-auth-core/testing';
import { render } from '../../../test/render';
import { resetClient, startClient } from '../../core/src/client';
import { resolveConfig } from '../../core/src/config';
import { SignInForm } from './sign-in-form.component';

/** The sign-in form drawn against auth-core's fake issuer: the brief's rules that hold for every port. */

const settle = async (view: { html(): Promise<string> }) => {
	for (let i = 0; i < 5; i++) {
		await new Promise((resolve) => setTimeout(resolve, 0));
		await view.html();
	}
	return view.html();
};

afterEach(() => resetClient());

describe('the sign-in form', () => {
	it('"Email me a code" can be pressed before an email is typed, and says under the field what is missing', async () => {
		// An app set to codes, drawn with its options (nothing asked of Bridge).
		TestBed.resetTestingModule();
		const view = await render(SignInForm, { props: { preview: { methods: ['password', 'magicLink'], social: [], signUp: true, emailConfirmation: 'code', app: { name: 'Acme', logo: null } } } });
		const out = await settle(view);
		const row = /<button[^>]*data-bridge-magic-link-send[^>]*>/.exec(out)?.[0] ?? '';
		expect(row).not.toBe('');
		expect(row).not.toMatch(/disabled/);
		expect(out).toContain('Email me a code');
		(view.element.querySelector('button[data-bridge-magic-link-send]') as HTMLButtonElement).click();
		const after = await settle(view);
		expect(after).toMatch(/data-bridge-field-error="email"/);
		expect(after).toContain('id="login-email-problem"');
	});

	it('puts its class on the form, as bridge-svelte does', async () => {
		TestBed.resetTestingModule();
		const view = await render(SignInForm, { props: { preview: { methods: ['password'], social: [], signUp: true, app: { name: 'Acme', logo: null } }, class: 'my-form' } });
		const out = await settle(view);
		expect(out).toMatch(/<bridge-auth-form-wrapper[^>]*class="my-form"[^>]*data-bridge-sign-in-step="credentials"|<bridge-auth-form-wrapper[^>]*data-bridge-sign-in-step="credentials"[^>]*class="my-form"/);
	});

	it('signs in with the password, against the fake issuer', async () => {
		const fake = createFakeIssuer();
		fake.addPerson({ email: 'anna@acme.test', password: 'correct horse battery', workspaces: [{ id: 'ws', name: 'Acme' }] });
		startClient(resolveConfig({ issuer: fake.issuer }, undefined), { fetch: fake.fetch, storage: memoryStorage(), autoRefresh: false, locks: null, tabChannel: null, live: false });
		let signedIn = 0;
		TestBed.resetTestingModule();
		const view = await render(SignInForm, { props: { onSignIn: () => signedIn++ } });
		await settle(view);
		const email = view.element.querySelector<HTMLInputElement>('#login-email')!;
		const password = view.element.querySelector<HTMLInputElement>('#login-password')!;
		email.value = 'anna@acme.test';
		email.dispatchEvent(new Event('input'));
		password.value = 'correct horse battery';
		password.dispatchEvent(new Event('input'));
		view.element.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
		await settle(view);
		expect(signedIn).toBe(1);
	});
});
