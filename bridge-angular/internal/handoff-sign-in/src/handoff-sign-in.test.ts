import { describe, expect, it } from 'vitest';
import { render } from '../../../test/render';
import { HandoffSignIn } from './handoff-sign-in.component';

describe('the hand-off page', () => {
	it('says it is not offered when the bootstrap has no hand-off', async () => {
		const page = await render(HandoffSignIn);
		const html = await page.html();
		expect(html).toContain('data-bridge-handoff="not-offered"');
		expect(html).toContain('data-variant="info"');
		expect(html).not.toContain('<form');
	});
});
