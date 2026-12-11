import { describe, expect, it } from 'vitest';
import { componentSource } from '../../../test/render';

/**
 * Enter submits every end-user form, once, and nothing submits by itself (bridge-svelte's enter-submits test, the part for
 * the sign-up group's screens: SignUpForm, VerifyEmail, HandoffSignIn, DeleteAccount, DeviceApproval; the sign-in group's
 * screens are held with them).
 *
 * In a browser, Enter in a field submits its form through the form's submit button (or, with one field, with no button).
 * So the gap that would break it is structural, and this test holds the structure of every screen: every text field is
 * inside a `<form (submit)>`; the form has a submit button that is not the show/hide toggle; the submit handler stops a
 * second press while it works; and no field submits on input or on a key by itself.
 */

const SCREENS = ['sign-up-form', 'verify-email', 'handoff-sign-in', 'delete-account', 'device-approval'].map((name) => ({ name, source: componentSource(name) }));

/** The `<form ...>...</form>` blocks of a screen. */
function forms(source: string): string[] {
	return [...source.matchAll(/<form\b[\s\S]*?<\/form>/g)].map((m) => m[0]);
}

/** The screen without its forms: what is left must hold no text field. */
function outside(source: string): string {
	return source.replace(/<form\b[\s\S]*?<\/form>/g, '');
}

const TEXT_FIELD = /<(input|bridge-password-input|bridge-phone-input)\b(?![^>]*type="(checkbox|radio|button|submit|hidden)")/;
/** A field's tags, whole. */
const FIELD_TAG = /<(input|bridge-password-input|bridge-phone-input)\b[^>]*>/g;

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
		// A field listens to what is typed only to keep it (bridge-svelte's bind:value), never to send; and to no key.
		for (const field of source.match(FIELD_TAG) ?? []) {
			expect(field).not.toMatch(/\((keyup|keydown|keypress)[.)]/);
			for (const [, handler] of field.matchAll(/\((?:input|change)\)="([^"]*)"/g)) {
				expect(handler).toMatch(/^(\w+\.set\(|setOwn\()/);
				expect(handler).not.toMatch(/submit|send|open\(|remove\(|choose/i);
			}
		}
		expect(source).not.toMatch(/effect\([^)]*submit/);
		expect(source).not.toMatch(/requestSubmit\(|\.submit\(\)/);
	});

	// TBP-1103, TBP-1085: Enter always reaches the form. A submit button greyed out until the page knows the fields are filled
	// stops Enter dead when a browser filled them in by itself (the page is not told until a key is pressed); the browser's own
	// bubble is off (novalidate) and the form says under each field what blocks it.
	it.each(['sign-up-form', 'handoff-sign-in', 'verify-email'].map((name) => [name, componentSource(name)]))('%s: every form checks its own fields, and no submit button waits greyed out for one', (_, source) => {
		for (const form of forms(source)) {
			expect(form).toMatch(/<form\b[^>]*\bnovalidate\b/);
			for (const button of form.match(/<button[^>]*type="submit"[^>]*>/g) ?? []) {
				expect(button).not.toMatch(/\[disabled\]="[^"]*(\.trim\(\)|!password|!current|!confirm|code\(?\)?\.length|=== '')/);
			}
		}
	});

	// TBP-1284: the same for a plain button that sends what a field holds: it is never greyed out waiting for the field.
	it.each(['sign-up-form', 'handoff-sign-in', 'verify-email'].map((name) => [name, componentSource(name)]))('%s: no button waits greyed out for a field', (_, source) => {
		for (const button of source.match(/<button[^>]*>/g) ?? []) {
			expect(button).not.toMatch(/\[disabled\]="[^"]*(\.trim\(\)|!password|!current|!confirm|code\(?\)?\.length|=== '')/);
		}
	});

	it.each([
		['sign-up-form', /async submit\(event: Event\)[\s\S]{0,120}if \(this\.loading\(\)\) return/],
		['handoff-sign-in', /async submit\(event: Event\)[\s\S]{0,160}if \(this\.loading\(\)/],
		['verify-email', /async choosePassword\(event: Event\)[\s\S]{0,200}view\.sending\) return/],
		['delete-account', /async remove\(\)[\s\S]{0,80}if \(this\.busy\(\)/],
		['device-approval', /async open\(event\?: Event\)[\s\S]{0,120}if \(this\.busy\(\)\) return/],
	] as const)('%s: a second press while it works does nothing', (name, guard) => {
		expect(SCREENS.find((s) => s.name === name)!.source).toMatch(guard);
	});
});

describe('every end-user screen of the sign-up group is held by the test above', () => {
	it('lists each of the group\'s components that has a text field', () => {
		const held = new Set(SCREENS.map((s) => s.name));
		const group = ['profile-name', 'hosted-callback', 'email-change-landing', 'device-approval', 'approvals', 'delete-account', 'sign-up-form', 'verify-email', 'magic-link-landing', 'passkey-setup-landing', 'handoff-sign-in', 'invite-landing', 'hosted-sign-in'];
		const withFields = group.filter((name) => TEXT_FIELD.test(componentSource(name)));
		expect(withFields.filter((name) => !held.has(name))).toEqual([]);
	});
});
