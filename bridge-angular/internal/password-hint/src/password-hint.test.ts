import { describe, expect, it } from 'vitest';
import { PLUGIN_LOCALES } from '../../core/src/messages.testing';

/**
 * TBP-1042: the hint in a new-password field says the app's own minimum length, the same number and the same words
 * as the checklist under it. (Each form's own use is tested with the form.)
 */
describe('the new-password hint follows the app\'s minimum length (TBP-1042)', () => {
	it('has the words in all 12 languages, with the number in its place', () => {
		const languages = Object.keys(PLUGIN_LOCALES);
		expect(languages).toHaveLength(12);
		for (const language of languages) {
			const text = (PLUGIN_LOCALES as Record<string, Record<string, string>>)[language]?.['rules.minLength'];
			expect(text, language).toMatch(/\{count\}/);
		}
	});
});
