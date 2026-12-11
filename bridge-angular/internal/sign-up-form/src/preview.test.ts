import { describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import type { SignInOptions } from '@nebulr-group/bridge-auth-core';
import { componentSource, render } from '../../../test/render';
import { SignUpForm } from './sign-up-form.component';

/**
 * A form drawn as a preview (TBP-1083): the dashboard's preview of the sign-in page draws the real forms with the app's
 * options. (The sign-in and forgot-password parts are with those forms.)
 */

const source = () => componentSource('sign-up-form');
/** The body of the form's first-render hook (bridge-svelte's onMount), up to the first call to Bridge. */
const beforeBridge = () => {
	const text = source();
	const start = text.indexOf('afterNextRender(() => {');
	return text.slice(start, text.indexOf('getBridge()', start));
};

describe('a form given `preview` asks Bridge for nothing', () => {
	it('SignUpForm takes the given options and returns before its first call to Bridge', () => {
		expect(source()).toMatch(/readonly preview = input<SignInOptions \| undefined>\(undefined\);/);
		expect(beforeBridge()).toMatch(/if \(preview !== undefined\) \{[\s\S]*?return;\n\s*\}/);
	});

	it('the sign-up form takes the given fields and loads no bot check', () => {
		expect(beforeBridge()).toMatch(/this\.fields\.set\(previewFields\)/);
		expect(source()).toContain('this.invite() || this.preview() !== undefined ? undefined : this.options()?.botCheck');
	});

	it('draws the form with the given options, and no bot check, with nothing asked of Bridge (no client started)', async () => {
		TestBed.resetTestingModule();
		const preview: SignInOptions = {
			app: { id: 'app', name: 'Acme', logo: null },
			signUp: true,
			signUpNotice: { terms: 'https://acme.test/terms', privacy: 'https://acme.test/privacy' },
			methods: ['password'],
			password: { minLength: 12 } as SignInOptions['password'],
			botCheck: { provider: 'turnstile', siteKey: 'site' },
		};
		const page = await render(SignUpForm, { props: { preview } });
		const html = await page.html();
		expect(html).toContain('data-bridge-sign-up-step="form"');
		expect(html).toContain('id="signup-email"');
		expect(html).toContain('id="signup-password"');
		expect(html).toContain('placeholder="At least 12 characters"');
		expect(html).toContain("By continuing you accept Acme's ");
		expect(html).not.toContain('bridge-bot-check');
	});
});

describe('a form is not drawn with guessed options before the app\'s are read (TBP-1083)', () => {
	it('SignUpForm shows its heading and a spinner until the options are read or could not be, then the form', () => {
		const text = source();
		expect(text).toMatch(/optionsPending = linkedSignal\(\(\) => this\.preview\(\) === undefined/);
		expect(text).toContain('.finally(() => this.optionsPending.set(false));');
		const loading = text.indexOf('data-bridge-sign-up-step="loading"');
		expect(loading).toBeGreaterThan(-1);
		// The loading step comes before the form's own step in the markup, so the form is never drawn while it waits.
		expect(loading).toBeLessThan(text.lastIndexOf('} @else {'));
		expect(loading).toBeLessThan(text.indexOf('data-bridge-sign-up-step="form"'));
	});

	it('an invite and a preview are drawn at once', () => {
		expect(source()).toContain('linkedSignal(() => this.preview() === undefined && !this.invite())');
	});
});
