/**
 * TBP-1142: every code entry draws its boxes with <CodeInput>: the first box has the cursor when they show, and a new
 * refusal empties them with the cursor back in the first. (The forms' own part, a refusal said right under the boxes, is
 * tested with each form.)
 */
import { describe, expect, it } from 'vitest';
import { componentSource, render } from '../../../test/render';
import { CodeInput } from './code-input.component';

describe('code boxes (TBP-1142)', () => {
	it('the field takes the cursor the first time it is enabled, and a new refusal empties it and focuses it again', () => {
		const input = componentSource('code-input');
		expect(input).toMatch(/if \(!this\.focusOnShow\(\) \|\| this\.shown \|\| this\.disabled\(\) \|\| this\.field\(\) === undefined\) return;\s*this\.shown = true;\s*this\.focusSoon\(\)/);
		expect(input).toMatch(/if \(this\.disabled\(\) \|\| refused === this\.answered\) return;\s*this\.answered = refused;\s*this\.value\.set\(''\);\s*this\.focusSoon\(\)/);
		expect(input).toContain('#field');
	});

	it('draws one field as six boxes that takes digits only, with the code suggestions of the keyboard', async () => {
		const { element, fixture } = await render(CodeInput, { props: { label: 'Code', value: '12' } });
		const field = element.querySelector('input') as HTMLInputElement;
		expect(field.getAttribute('inputmode')).toBe('numeric');
		expect(field.getAttribute('autocomplete')).toBe('one-time-code');
		expect(element.querySelectorAll('.bridge-code-slot')).toHaveLength(6);
		expect(element.querySelector('.bridge-code-slot[data-filled="true"]')?.textContent).toBe('1');
		let done = '';
		fixture.componentRef.setInput('onComplete', (code: string) => (done = code));
		field.value = 'Your code: 123 456';
		field.dispatchEvent(new Event('input'));
		expect(done).toBe('123456');
		expect(fixture.componentInstance.value()).toBe('123456');
	});

	it('a new refusal empties the boxes', async () => {
		const { fixture } = await render(CodeInput, { props: { label: 'Code', value: '123456' } });
		fixture.componentRef.setInput('error', 'Wrong code.');
		fixture.detectChanges();
		await fixture.whenStable();
		expect(fixture.componentInstance.value()).toBe('');
	});
});
