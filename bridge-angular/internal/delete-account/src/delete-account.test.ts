import { describe, expect, it } from 'vitest';
import { render } from '../../../test/render';
import { DeleteAccount } from './delete-account.component';

describe('deleting one\'s account (TBP-985)', () => {
	it('says what goes before anything is asked, with one button to start', async () => {
		const page = await render(DeleteAccount);
		expect(page.element.classList.contains('bridge-delete-account')).toBe(true);
		expect(page.element.hasAttribute('data-bridge-delete-account')).toBe(true);
		expect(page.body).toContain('data-bridge-delete-account-start');
		(page.element.querySelector('[data-bridge-delete-account-start]') as HTMLButtonElement).click();
		const open = await page.html();
		expect(open).toContain('data-bridge-delete-account-warning');
		// Nobody signed in: no address to type, so the confirm button stays off.
		expect((page.element.querySelector('[data-bridge-delete-account-confirm]') as HTMLButtonElement).disabled).toBe(true);
	});
});
