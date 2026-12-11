import { describe, expect, it } from 'vitest';
import { render } from '../../../test/render';
import { HostedCallback } from './hosted-callback.component';

describe('the hosted callback', () => {
	it('says so, with the way back to sign in, when the return cannot be finished', async () => {
		const page = await render(HostedCallback);
		await new Promise((resolve) => setTimeout(resolve, 0));
		const html = await page.html();
		expect(html).toContain('data-bridge-hosted="failed"');
		expect(html).toContain('href="/auth/sign-in"');
	});
});
