import { describe, expect, it } from 'vitest';
import { render } from '../../../test/render';
import { ProfileName } from './profile-name.component';

describe('the profile name', () => {
	it('shows nothing while nobody is signed in: the element is hidden, with no text', async () => {
		const page = await render(ProfileName);
		expect(page.element.hasAttribute('hidden')).toBe(true);
		expect(page.element.hasAttribute('data-bridge-profile-name')).toBe(true);
		expect(page.body.trim()).toBe('');
	});
});
