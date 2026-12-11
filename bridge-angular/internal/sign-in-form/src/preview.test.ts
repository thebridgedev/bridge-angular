import { afterEach, describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import type { SignInOptions } from '@nebulr-group/bridge-auth-core';
import { render } from '../../../test/render';
import { componentSource } from '../../../test/source';
import { carryEmail, takeCarriedEmail } from '../../core/src/carry';
import { ForgotPassword } from '@nebulr-group/bridge-angular/internal/forgot-password';
import { SignInForm } from './sign-in-form.component';

/**
 * A form drawn as a preview (TBP-1083): the dashboard's preview of the sign-in page draws the real forms with the app's
 * options (bridge-svelte's auth/preview.test.ts: the SignInForm and ForgotPassword parts; SignUpForm's are its own).
 */

const source = componentSource;
/** The body of the form's first afterNextRender (bridge-svelte's onMount), up to the first call to Bridge. */
const beforeBridge = (name: string) => {
	const text = source(name);
	const start = text.indexOf('afterNextRender(() => {');
	// SignInForm moves the rest of its onMount into `mount()`, which calls Bridge first thing.
	const ends = [text.indexOf('getBridge()', start), text.indexOf('this.mount()', start)].filter((at) => at > -1);
	return text.slice(start, Math.min(...ends));
};

const options = (extra: Partial<SignInOptions> = {}): SignInOptions => ({ methods: ['password', 'passkeys'], social: ['google'], signUp: true, app: { name: 'Acme', logo: null }, ...extra }) as unknown as SignInOptions;

afterEach(() => takeCarriedEmail());

describe('a form given `preview` asks Bridge for nothing', () => {
	for (const name of ['sign-in-form', 'forgot-password']) {
		it(`${name} takes the given options and returns before its first call to Bridge`, () => {
			expect(source(name)).toMatch(/readonly preview = input<SignInOptions \| undefined>\(undefined\);/);
			expect(beforeBridge(name)).toMatch(/if \(preview !== undefined\) \{[\s\S]*?return;\n\s*\}/);
		});
	}

	it('the sign-in form shows the passkey button where the options offer passkeys, without starting the autofill wait', () => {
		const mount = beforeBridge('sign-in-form');
		expect(mount).toContain("this.passkeySupported.set(preview.methods.includes('passkeys'));");
		expect(mount).not.toContain('startAutofill');
	});

	it('the forgot-password form takes no address carried from another screen', () => {
		expect(source('forgot-password')).toContain("this.email.set(preview === undefined ? takeCarriedEmail() : '');");
	});

	it('draws without a Bridge client: the sign-in form with its options, and the forgot-password form without the carried address', async () => {
		TestBed.resetTestingModule();
		const view = await render(SignInForm, { props: { preview: options() } });
		const out = await view.html();
		expect(out).toContain('data-bridge-sign-in-step="credentials"');
		expect(out).toContain('data-bridge-passkey-sign-in');
		expect(out).toContain('data-bridge-social-provider="google"');
		carryEmail('anna@acme.test');
		TestBed.resetTestingModule();
		const forgot = (await render(ForgotPassword, { props: { preview: options() } })).body;
		expect(forgot).toContain('data-bridge-forgot-password="form"');
		expect(forgot).not.toContain('anna@acme.test');
		expect(takeCarriedEmail()).toBe('anna@acme.test');
	});
});

describe("a form is not drawn with guessed options before the app's are read (TBP-1083)", () => {
	for (const [name, step] of [
		['sign-in-form', 'data-bridge-sign-in-step="loading"'],
		['forgot-password', 'data-bridge-forgot-password="loading"'],
	] as const) {
		it(`${name} shows its heading and a spinner until the options are read or could not be, then the form`, () => {
			const text = source(name);
			expect(text).toMatch(/this\.optionsPending\.set\(preview === undefined\)/);
			expect(text).toContain('.finally(() => this.optionsPending.set(false));');
			const loading = text.indexOf(step);
			expect(loading).toBeGreaterThan(-1);
			// The loading step comes before the form's own step in the markup, so the form is never drawn while it waits.
			expect(loading).toBeLessThan(text.lastIndexOf('} @else {'));
		});
	}
});
