import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { componentSource } from '../../../test/render';

/**
 * TBP-1042: the hint in a new-password field says the app's own minimum length, the same number and the same words as the
 * checklist under it, never a fixed "At least 8 characters" when the app asks for 12 or 15. (The words in all 12 languages
 * are tested in internal/password-hint.)
 */

/** Every new-password field of the end-user screens, with how many each screen has. SetPassword is held when its entry exists. */
const SCREENS: [string, number][] = [
	['sign-up-form', 2],
	['verify-email', 1],
	...(existsSync(join(process.cwd(), 'internal', 'set-password', 'src', 'set-password.component.ts')) ? [['set-password', 1] as [string, number]] : []),
];

describe('the new-password hint follows the app\'s minimum length (TBP-1042)', () => {
	it.each(SCREENS)('%s: every new-password field\'s hint is the checklist\'s minimum, with the app\'s number', (name, count) => {
		const source = componentSource(name);
		expect(source).toBeTruthy();
		expect(source).not.toContain("t()('placeholder.newPassword')");
		const hints = source.match(/\[placeholder\]="t\(\)\('rules\.minLength', \{ count: minLength\(\) \}\)"/g) ?? [];
		expect(hints).toHaveLength(count);
		expect(source).toMatch(/minLength = computed\(\(\) => \(?this\.rules\(\)|minLength = computed\(\(\) => this\.options\(\)\?\.password\?\.minLength/);
	});
});
