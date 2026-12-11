import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { parseAuthPage } from '../../core/src/routes';
import { PLUGIN_LOCALES } from '../../core/src/messages.testing';
import { componentSource, render } from '../../../test/render';
import * as entry from './index';
import { DeviceApproval } from './device-approval.component';

/**
 * Sign-in on a device such as a TV (TBP-875): the auth routes serve `/auth/device`, where the signed-in person
 * approves a device's code; the page keeps the warning to approve only a code they started.
 */

describe('the device page', () => {
	it('is one of the auth pages, exported on its own too', () => {
		expect(parseAuthPage('device')).toBe('device');
		expect(entry.DeviceApproval).toBeDefined();
	});

	it('asks with the device\'s name, shows the code and the warning, and answers with the person\'s own session', () => {
		const page = componentSource('device-approval');
		expect(page).toContain("t()('device.asks', { device: ask.name })");
		expect(page).toContain("t()('device.warning')");
		expect(page).toContain('deviceSignIn.open(');
		expect(page).toContain('ask.approve()');
		expect(page).toContain('ask.deny()');
	});

	it('sends a signed-out person to sign in first, and back (the auth routes, when their entry exists)', () => {
		const page = join(process.cwd(), 'internal', 'auth-routes', 'src', 'auth-page.component.ts');
		if (!existsSync(page)) return;
		expect(readFileSync(page, 'utf8')).toContain("current !== 'profile' && current !== 'device'");
	});

	it('has its words in every language, with the device\'s name', () => {
		for (const [locale, messages] of Object.entries(PLUGIN_LOCALES)) {
			expect(messages['device.asks'], locale).toContain('{device}');
			expect(messages['device.warning'], locale).not.toBe('');
			expect(messages['tools.device'], locale).not.toBe('');
		}
	});

	it('draws the code form first, with the code from the address tidied as the device shows it', async () => {
		TestBed.resetTestingModule();
		const page = await render(DeviceApproval, { props: { code: 'ab' } });
		const html = await page.html();
		expect(html).toContain('data-bridge-device-approval="code"');
		expect(html).toContain('data-bridge-auth-form');
		expect(html).toMatch(/<form novalidate="">/);
		expect((page.element.querySelector('[data-bridge-device-code-input]') as HTMLInputElement).value).toBe('AB');
	});
});
