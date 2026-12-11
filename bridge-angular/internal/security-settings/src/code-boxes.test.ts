/**
 * TBP-1142, the Security settings' part (bridge-svelte's shared/code-boxes.test.ts): a refused code is said right under
 * the code boxes, in a FieldError with `data-bridge-security-code-error`, and while a way is being added a wrong code goes
 * there, not to the top.
 */
import { describe, expect, it } from 'vitest';
import { componentSource } from '../../../test/render';

describe('code boxes (TBP-1142): Security settings', () => {
	it('Security settings: the refusal goes to the boxes and is said right under them', () => {
		const form = componentSource('security-settings');
		const fields = [...form.matchAll(/<bridge-code-input [^\n]*\[error\]="(\w+)\(\)"[^\n]*\/>\n\s*(?:<!--[^\n]*-->\n\s*)?<bridge-field-error [^\n]*/g)];
		// Both ways that take a code (the authenticator app and the phone).
		expect(fields, 'a FieldError right after each CodeInput').toHaveLength(2);
		for (const field of fields) {
			expect(field[0]).toContain('data-bridge-security-code-error');
			expect(field[0]).toMatch(new RegExp(`\\[message\\]="(?:codeProblem\\(\\) \\?\\? )?${field[1]}\\(\\)"`));
		}
	});

	it('Security settings says a wrong code under the boxes while adding, not at the top', () => {
		const settings = componentSource('security-settings');
		expect(settings).toMatch(/if \(this\.adding\(\) !== null\) this\.codeFailure\.set\(codeErrorMessage\(error, t\)\);\s*else this\.failure\.set\(codeErrorMessage\(error, t\)\);/);
	});
});
