/**
 * TBP-1142: every code entry draws its boxes with <bridge-code-input>: a refused code is said right under them (the
 * EmailCodeScreen and SecondStepForm parts of bridge-svelte's shared/code-boxes.test.ts; the CodeInput part is in
 * internal/code-input). TBP-1129: the passkey offer's two answers are apart, a dot between them, each a 44 px tap target.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { componentSource } from '../../../test/source';

describe('code boxes (TBP-1142)', () => {
	for (const [name, entry, hook] of [
		['the second step', 'second-step-form', 'data-bridge-second-step-error'],
		['an emailed code', 'email-code-screen', 'data-bridge-code-error'],
	] as const) {
		it(`${name}: the refusal goes to the boxes and is said right under them`, () => {
			const form = componentSource(entry);
			const field = /<bridge-code-input [^\n]*\[error\]="(\w+)\(\)"[^\n]*\/>\n\s*(?:<!--[^\n]*-->\n\s*)?<bridge-field-error [^\n]*/.exec(form);
			expect(field, 'a FieldError right after the CodeInput').not.toBeNull();
			expect(field?.[0]).toContain(hook);
			expect(field?.[0]).toMatch(new RegExp(`\\[message\\]="(?:codeProblem\\(\\) \\?\\? )?${field?.[1]}\\(\\)"`));
		});
	}
});

describe('the passkey offer answers (TBP-1129)', () => {
	it('a dot between "Not now" and "Don\'t ask again", and each at least 44 px high', () => {
		const offer = componentSource('passkey-offer');
		expect(offer).toMatch(/data-bridge-passkey-offer-later[^\n]*\n\s*<span class="bridge-offer-sep" aria-hidden="true">·<\/span>\n\s*<button[^\n]*data-bridge-passkey-offer-never/);
		const css = readFileSync(join(process.cwd(), 'styles.css'), 'utf8');
		expect(css).toMatch(/\[data-bridge-auth-form\] \.bridge-offer-answers \.bridge-link \{\s*min-height: 44px;/);
	});
});
