import { describe, expect, it } from 'vitest';
import { componentSource } from '../../../test/source';

/**
 * Enter submits every end-user form, once, and nothing submits by itself (bridge-svelte's auth/enter-submits.test.ts, for
 * the sign-in screens of this entry family: SignInForm, SetPassword, ForgotPassword, SecondStepForm, EmailCodeScreen; the
 * other screens' parts are theirs).
 *
 * In a browser, Enter in a field submits its form through the form's submit button (or, with one field, with no
 * button). So the gap that would break it is structural, and this test holds the structure of every screen: every text
 * field is inside a `<form (submit)>`; the form has a submit button that is not the show/hide toggle; the submit handler
 * stops a second press while it works; and no field submits on input or on a key by itself, not even a code field when
 * its last digit is typed.
 */

const SCREENS = ['sign-in-form', 'set-password', 'forgot-password', 'second-step-form'].map((name) => ({ name, source: componentSource(name) }));
const CHECKED = ['sign-in-form', 'forgot-password', 'email-code-screen', 'set-password'].map((name) => [name, componentSource(name)]);

/** The `<form ...>...</form>` blocks of a screen. */
function forms(source: string): string[] {
	return [...source.matchAll(/<form\b[\s\S]*?<\/form>/g)].map((m) => m[0]);
}

/** The screen without its forms: what is left must hold no text field. */
function outside(source: string): string {
	return source.replace(/<form\b[\s\S]*?<\/form>/g, '');
}

const TEXT_FIELD = /<(input|bridge-password-input|bridge-phone-input)\b(?![^>]*type="(checkbox|radio|button|submit|hidden)")/;
/** A button greyed out until a field is filled. */
const WAITS_FOR_FIELD = /\[disabled\]="[^"]*(\.trim\(\)|!password|!current|!confirm|code\(\)\.length|code\.length|=== '')/;

describe('Enter submits every end-user screen', () => {
	it.each(SCREENS.map((s) => [s.name, s.source]))('%s: every text field is inside a form that submits', (_, source) => {
		expect(source).toBeTruthy();
		const all = forms(source);
		expect(all.length).toBeGreaterThan(0);
		expect(outside(source)).not.toMatch(TEXT_FIELD);
		for (const form of all) {
			expect(form).toMatch(/<form\b[^>]*\(submit\)=/);
			// A submit button of the form's own (the show/hide toggle is type="button"), or one field alone.
			const fields = form.match(new RegExp(TEXT_FIELD.source, 'g')) ?? [];
			expect(/<button[^>]*type="submit"/.test(form) || fields.length === 1).toBe(true);
		}
	});

	it.each(SCREENS.map((s) => [s.name, s.source]))('%s: submits only on Enter or the button, never by itself', (_, source) => {
		// No field submits as it is typed, or on a key it watches for: a field's (input) only keeps what it holds.
		expect(source).not.toMatch(/<(input|bridge-password-input|bridge-phone-input)\b[^>]*\((keyup|keydown|keypress)[.)]/);
		for (const handler of source.match(/\(input\)="[^"]*"/g) ?? []) expect(handler).toMatch(/^\(input\)="\w+\.set\(valueOf\(\$event\)\)"$/);
		expect(source).not.toMatch(/effect\(\(\) => [^\n]*submit/);
		expect(source).not.toMatch(/requestSubmit\(|\.submit\(\)/);
	});

	// TBP-1103, TBP-1085: Enter always reaches the form. A submit button greyed out until the page knows the fields are filled
	// stops Enter dead when a browser filled them in by itself (the page is not told until a key is pressed); the browser's own
	// bubble is off (novalidate) and the form says under each field what blocks it.
	it.each(CHECKED)('%s: every form checks its own fields, and no submit button waits greyed out for one', (_, source) => {
		for (const form of forms(source)) {
			expect(form).toMatch(/<form\b[^>]*\bnovalidate\b/);
			for (const button of form.match(/<button[^>]*type="submit"[^>]*>/g) ?? []) expect(button).not.toMatch(WAITS_FOR_FIELD);
		}
	});

	// TBP-1284: the same for a plain button that sends what a field holds, such as "Email me a code" under the password form:
	// it is never greyed out waiting for the field, and says under the field what is missing when pressed.
	it.each(CHECKED)('%s: no button waits greyed out for a field', (_, source) => {
		for (const button of source.match(/<button[^>]*>/g) ?? []) expect(button).not.toMatch(WAITS_FOR_FIELD);
	});

	it("SignInForm: \"Email me a code\" checks the password form's email field, as the form's own button does", () => {
		const source = componentSource('sign-in-form');
		expect(source).toMatch(/<form novalidate \(submit\)="submit\(\$event\)" #passwordForm>/);
		expect(source).toMatch(/: \(this\.passwordFormRef\(\)\?\.nativeElement \?\? null\);\s*if \(form \? !this\.checkFields\(form\)/);
	});

	it("the shared password field's toggle is a plain button, so Enter never presses it", () => {
		expect(componentSource('password-input')).toMatch(/<button\s+type="button"/);
	});

	it.each([
		['sign-in-form', /async submit\(event[\s\S]{0,120}if \(this\.loading\(\)\) return/],
		['forgot-password', /async submit\(event[\s\S]{0,120}if \(this\.loading\(\)\) return/],
		['set-password', /async submit\(event[\s\S]{0,120}if \(this\.loading\(\)/],
		['second-step-form', /async run\([\s\S]{0,80}if \(this\.loading\(\)\) return/],
	])('%s: a second press while it works does nothing', (name, guard) => {
		expect(componentSource(name)).toMatch(guard);
	});
});
