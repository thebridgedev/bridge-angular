/**
 * My profile's Security settings (TBP-835): the ready-made two-step and password component (TBP-848/869) is placed in it,
 * not copied, beside passkeys and the emailed link for someone who does not know their current password.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { componentSource } from '../../../test/render';

const css = () => readFileSync(join(process.cwd(), 'styles.css'), 'utf8');

describe("My profile's Security settings", () => {
	it('renders the ready-made <SecuritySettings> (two-step and change password), passkeys and the password link', () => {
		const section = componentSource('profile-security-settings');
		expect(section).toContain("import { SecuritySettings as TwoStepAndPassword } from '@nebulr-group/bridge-angular/internal/security-settings'");
		// The password is its own section (TBP-1141): the two-step component shows none of it.
		expect(section).toMatch(/<bridge-security-settings[^>]*\[showPassword\]="false"/);
		expect(section).toContain('<bridge-passkey-manager');
		expect(section).toContain('profile.password.forgot');
		// One implementation: no second copy of the two-step screens in the profile folder.
		expect(section).not.toContain('security.totp');
	});

	it("My profile shows it unless showSecurity is false", () => {
		expect(componentSource('my-profile')).toMatch(/@if \(showSecurity\(\)\) \{\s*<bridge-profile-security-settings /);
	});

	it("inside My profile's own card, the settings it places keep their look but draw no second card (TBP-999 x TBP-835)", () => {
		const sheet = css();
		const rule = /\.bridge-profile-section :where\(\.bridge-security, \.bridge-change-password, \.bridge-passkeys[^)]*\) \{([^}]*)\}/.exec(sheet)?.[1] ?? '';
		for (const each of ['border: 0', 'box-shadow: none', 'padding: 0', 'background: transparent']) expect(rule).toContain(each);
		// Later in the sheet than the card rule, so it wins at the same weight.
		expect(sheet.indexOf('.bridge-profile-section :where(')).toBeGreaterThan(sheet.indexOf(':where(.bridge-security, .bridge-change-password'));
		expect(componentSource('profile-security-settings')).not.toContain('data-bridge-plain');
	});

	it("My profile's selects look like its fields", () => {
		const profile = componentSource('my-profile');
		expect(profile).toMatch(/<select\s+\[attr\.id\]="id"\s+class="bridge-input"/);
		expect(profile).toMatch(/<select id="bridge-profile-language" class="bridge-input"/);
	});

	it('someone with no password is offered "Set a password" by an emailed link, never Change password with a Current password field (TBP-1075)', () => {
		const section = componentSource('profile-security-settings');
		expect(section).toContain('passkeys.passwordState()');
		expect(section).toMatch(/@if \(methods\(\)!\.includes\('password'\) && passwordSet\(\) === false\) \{[\s\S]*profile\.password\.noneText[\s\S]*data-bridge-profile-password-set[\s\S]*profile\.password\.set'\)/);
	});

	it('one Password section (TBP-1141): Set a password with none; with one, Change password, the emailed link and Remove where allowed; passkeys show no second one', () => {
		const section = componentSource('profile-security-settings');
		// Two blocks, either-or, each headed Password; nothing else in the section is headed Password.
		expect(section.match(/password\.rowHeading/g)).toHaveLength(2);
		expect(section).toMatch(/@if \(methods\(\)!\.includes\('password'\) && passwordSet\(\) === false\) \{[\s\S]*\} @else if \(methods\(\)!\.includes\('password'\)\) \{[\s\S]*<bridge-change-password \[heading\]="null"[\s\S]*profile\.password\.forgot[\s\S]*<bridge-password-removal[^>]*\[brief\]="true"/);
		expect(section).toMatch(/@if \(passwordState\(\)\?\.set\) \{\s*<bridge-password-removal/);
		expect(section).toMatch(/<bridge-passkey-manager \[showPassword\]="false"/);
		// Passkeys alone still show the password row, through the same removal.
		const manager = componentSource('passkey-manager');
		expect(manager).toMatch(/@if \(showPassword\(\) && password\(\) !== null\) \{[\s\S]*<bridge-password-removal \[password\]="password\(\)!"/);
		expect(manager).toContain('showPassword = input(true)');
	});

	it('adding a passkey: the name field is labelled, a device that has one already is told to add one on another device, next to the button (TBP-1075)', () => {
		const manager = componentSource('passkey-manager');
		expect(manager).toMatch(/<label for="bridge-passkey-name">\{\{ t\(\)\('passkey\.nameLabel'\) \}\}<\/label>\s*<input id="bridge-passkey-name"/);
		expect(manager).toMatch(/error\.code === 'passkey_exists'\) \{\s*this\.deviceHasOne\.set\(true\);\s*this\.addFailure\.set\(this\.t\(\)\('passkey\.addAnotherHint'\)\)/);
		expect(manager).toContain("deviceHasOne() ? t()('passkey.addAnother') : t()('passkey.add')");
		// The error sits in the add form, under the button.
		const form = /class="bridge-passkey-add" data-bridge-passkey-add-form>[\s\S]*?<\/form>/.exec(manager)?.[0] ?? '';
		expect(form).toContain('data-bridge-passkey-add-error');
	});
});
