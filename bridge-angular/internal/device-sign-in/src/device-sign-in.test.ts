import { afterEach, describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { memoryStorage } from '@nebulr-group/bridge-auth-core';
import { render } from '../../../test/render';
import { componentSource } from '../../../test/source';
import { parseAuthPage, AUTH_PAGES } from '../../core/src/routes';
import { PLUGIN_LOCALES } from '../../core/src/messages.testing';
import { resetClient, startClient } from '../../core/src/client';
import { resolveConfig } from '../../core/src/config';
import { DeviceSignIn } from './device-sign-in.component';

/**
 * "Sign in with your phone" (TBP-1216): `<bridge-device-sign-in>`, the code view, served at `/auth/phone`; the sign-in
 * form's button and the TV-like opening. (The `/auth/phone` page of the routes is the auth-routes entry's own.)
 */

const source = componentSource;

/** A client whose answers never come: the view stays as it opens, as bridge-svelte's server render shows it. */
function waitingClient() {
	startClient(resolveConfig({ issuer: 'https://bridge.test/identity-access/apps/a' }, undefined), { fetch: () => new Promise<Response>(() => {}), storage: memoryStorage(), autoRefresh: false, locks: null, tabChannel: null, live: false });
}
const html = async (props: Record<string, unknown>) => {
	TestBed.resetTestingModule();
	return (await render(DeviceSignIn, { props })).fixture.nativeElement.outerHTML as string;
};

afterEach(() => resetClient());

describe('the code view', () => {
	it('is the /auth/phone page', () => {
		expect(AUTH_PAGES).toContain('phone');
		expect(parseAuthPage('phone')).toBe('phone');
	});

	it('opens getting a code, under its heading (the code is asked for once it is on the screen)', async () => {
		waitingClient();
		const body = await html({});
		expect(body).toContain('data-bridge-device-sign-in="starting"');
		expect(body).toContain('Sign in with your phone');
		expect(body).toContain('Getting a code…');
		expect(body).not.toContain('Use email instead');
		expect(await html({ onUseEmail: () => undefined, heading: 'Sign in on the TV' })).toContain('Use email instead');
		expect(await html({ heading: 'Sign in on the TV' })).toContain('Sign in on the TV');
	});

	it("starts with auth-core's deviceSignIn, shows the code, the QR code drawn here, the address, Copy link, Cancel and waiting", () => {
		const view = source('device-sign-in');
		expect(view).toContain('deviceSignIn.start({ name: shownName, page: await this.codePage() })');
		expect(view).toContain('<bridge-qr-code [value]="started()!.urlWithCode"');
		expect(view).toContain('data-bridge-device-sign-in-code>{{ started()!.code }}');
		expect(view).toContain('data-bridge-device-sign-in-address');
		expect(view).toContain('data-bridge-device-sign-in-copy');
		expect(view).toContain('data-bridge-device-sign-in-cancel');
		expect(view).toContain("t()('phone.waiting')");
	});

	it('says plainly what went wrong, and "Signed in as …" unless the page goes on by itself', () => {
		const view = source('device-sign-in');
		for (const key of ['phone.denied', 'phone.expired', 'phone.off', 'phone.failed']) expect(view).toContain(`t('${key}'`);
		for (const key of ['phone.signedInAs', 'phone.signedInNote']) expect(view).toContain(`t()('${key}'`);
		expect(view).toContain("@if (status() === 'signed-in' && !onSignedIn())");
	});

	it("names itself by the browser and computer, and approves on the app's own code page unless it signs in on Bridge's", () => {
		const view = source('device-sign-in');
		expect(view).toContain('this.name() ?? defaultDeviceName(navigator.userAgent');
		expect(view).toContain('signsInOnHostedPage(await getBridge().signIn.options())');
		expect(view).toContain("`${location.origin}${this.config?.authBase ?? '/auth'}/device`");
	});

	it("is bridge-svelte's <div class=\"bridge-device-sign-in\">: a class and the TV-like layout land on it", async () => {
		waitingClient();
		TestBed.resetTestingModule();
		const { fixture } = await render(DeviceSignIn, { props: { large: true } });
		const host = fixture.nativeElement as HTMLElement;
		expect(host.classList.contains('bridge-device-sign-in')).toBe(true);
		expect(host.classList.contains('bridge-device-sign-in-large')).toBe(true);
	});
});

describe('the sign-in page', () => {
	it('the form shows the button as the app chose, hidden on a phone-sized screen, and opens on the code as firstView says', () => {
		const form = source('sign-in-form');
		expect(form).toContain('data-bridge-phone-sign-in');
		expect(form).toContain("t()('phone.button')");
		expect(form).toContain("window.matchMedia('(max-width: 40rem)')");
		expect(form).toMatch(/protected readonly phoneButton = computed\(\s*\(\) =>\s*this\.stepOpen\(\) &&\s*!this\.phoneSized\(\)/);
		expect(form).toContain('firstView(this.phoneMode(), { tvLike: this.tvLike(), toCodePage: isCodePage(');
		expect(form).toContain('forRequest: this.config?.signInRequests === true');
		// As the only way there is no "Use email instead".
		expect(form).toContain("[onUseEmail]=\"phoneMode() === 'only' ? undefined");
	});

	it('has its words in every language', () => {
		const keys = Object.keys(PLUGIN_LOCALES['en'] as object).filter((key) => key.startsWith('phone.'));
		expect(keys.length).toBeGreaterThanOrEqual(20);
		for (const [locale, messages] of Object.entries(PLUGIN_LOCALES)) {
			for (const key of keys) expect((messages as Record<string, string>)[key], `${locale} ${key}`).toBeTruthy();
			expect((messages as Record<string, string>)['phone.intro'], locale).toContain('{address}');
			expect((messages as Record<string, string>)['phone.signedInAs'], locale).toContain('{email}');
			expect((messages as Record<string, string>)['phone.deviceName'], locale).toMatch(/\{browser\}.*\{system\}/);
		}
	});
});
