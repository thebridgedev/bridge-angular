import { describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { render } from '../../../test/render';
import { EmailChangeLanding } from './email-change-landing.component';

describe('the email change links', () => {
	it('show one button first, so a mail scanner that opens the link confirms nothing', async () => {
		TestBed.resetTestingModule();
		const page = await render(EmailChangeLanding, { props: { kind: 'email-change', token: 't' } });
		const html = await page.html();
		expect(html).toContain('data-bridge-email-link="email-change"');
		expect(html).toContain('data-bridge-email-link-step="ready"');
		expect(html).toContain('data-bridge-email-link-confirm');
		expect(html).toContain('href="/auth/sign-in"');
	});

	it('say the link is missing when there is none', async () => {
		TestBed.resetTestingModule();
		const page = await render(EmailChangeLanding, { props: { kind: 'email-revert' } });
		const html = await page.html();
		expect(html).toContain('data-bridge-email-link-step="failed"');
		expect(html).toContain('data-bridge-alert');
	});
});
