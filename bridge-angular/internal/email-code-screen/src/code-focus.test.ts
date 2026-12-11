import { describe, expect, it } from 'vitest';
import { render } from '../../../test/render';
import { componentSource } from '../../../test/source';
import { EmailCodeScreen } from './email-code-screen.component';

/**
 * TBP-1043: the email code screen puts the cursor in the code field when it opens, and again after a refused code
 * once the field takes input again. The browser check is the e2e spec `tbp-1043-code-field-focus` (three browsers);
 * this holds the structure.
 */

const source = componentSource('email-code-screen');

describe('the code field takes the focus (TBP-1043)', () => {
	it('focuses the code field when the screen opens', () => {
		expect(source).toMatch(/afterNextRender\(\(\) => \{[\s\S]*?this\.focusCode\(\);[\s\S]*?\}\);/);
	});

	it('focuses it again after a refused code, once loading is over and only when it can take input', () => {
		expect(source).toMatch(/finally \{\s*this\.loading\.set\(false\);\s*\}\s*if \(this\.failure\(\) !== null\) this\.focusCode\(\);/);
		expect(source).toMatch(/afterNextRender\([\s\S]{0,200}if \(field && !field\.disabled\) field\.focus\(\);/);
	});

	it('names the error for screen readers: an alert, and the field points to it', () => {
		// Since TBP-1142 the refused code is said right under the boxes, in FieldError (role="alert"), not in an Alert at the top.
		expect(source).toMatch(/<bridge-field-error id="bridge-code-error" field="code" \[message\]="failure\(\)"/);
		expect(source).toMatch(/\[describedBy\]="failure\(\) \? 'bridge-code-error' :/);
	});

	it('renders the same screen as before', async () => {
		const html = (await render(EmailCodeScreen, { props: { email: 'a…@acme.com', verify: async () => undefined, resend: async () => 60, onBack: () => undefined } })).body;
		expect(html).toContain('id="bridge-email-code"');
		expect(html).toContain('autocomplete="one-time-code"');
		// The id is the field's alone: the boxes' holder does not take it too.
		expect(html.match(/id="bridge-email-code"/g)).toHaveLength(1);
	});

	it('puts the cursor in the field when it opens, and again after a refused code', async () => {
		const { fixture, element } = await render(EmailCodeScreen, {
			props: {
				email: 'a…@acme.com',
				verify: async () => {
					throw new Error('wrong');
				},
				resend: async () => 60,
				onBack: () => undefined,
			},
		});
		// TestBed puts the component in the page, where a field can take the cursor.
		expect(element.isConnected).toBe(true);
		const field = element.querySelector<HTMLInputElement>('input[autocomplete="one-time-code"]')!;
		expect(document.activeElement).toBe(field);
		field.value = '123456';
		field.dispatchEvent(new Event('input'));
		fixture.detectChanges();
		await fixture.whenStable();
		await new Promise((resolve) => setTimeout(resolve, 0));
		fixture.detectChanges();
		await fixture.whenStable();
		expect(element.innerHTML).toContain('data-bridge-code-error');
		expect(document.activeElement).toBe(element.querySelector('input[autocomplete="one-time-code"]'));
	});
});
