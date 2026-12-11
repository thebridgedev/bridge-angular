import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { translator } from '../../core/src/i18n';
import { componentSource } from '../../../test/render';

/**
 * bridge-svelte's core/login-security.test.ts, the parts that read SignUpForm, VerifyEmail, HostedSignIn and InviteLanding
 * (the sign-in group holds the others). SetPassword is held here too when its entry exists.
 */

const hasEntry = (name: string): boolean => existsSync(join(process.cwd(), 'internal', name, 'src', `${name}.component.ts`));
const PASSWORD_SCREENS = ['sign-up-form', 'verify-email', ...(hasEntry('set-password') ? ['set-password'] : [])];

describe('the invisible bot check (TBP-83)', () => {
	it('runs on the sign-up form of one\'s own only: never on an invite, social or company sign-in', () => {
		const signUp = componentSource('sign-up-form');
		expect(signUp).toMatch(/botCheck = computed\(\(\) => \(this\.invite\(\) \|\| this\.preview\(\) !== undefined \? undefined : this\.options\(\)\?\.botCheck\)\)/);
		expect(signUp).toMatch(/@if \(botCheck\(\) !== undefined\) \{\s*<bridge-bot-check/);
		expect(signUp).toMatch(/turnstileToken/);
		for (const name of ['hosted-sign-in', 'invite-landing']) {
			expect([name, /BotCheck|bot-check|turnstile/i.test(componentSource(name))]).toEqual([name, false]);
		}
	});

	it('sends a field people never see, and how long the form took', () => {
		const signUp = componentSource('sign-up-form');
		expect(signUp).toMatch(/class="bridge-hp-field" aria-hidden="true"/);
		expect(signUp).toMatch(/tabindex="-1" autocomplete="off"/);
		expect(signUp).toMatch(/formMs: Date\.now\(\) - openedAt/);
	});
});

describe('leaked passwords (TBP-85)', () => {
	it('on Warn offers to use it anyway', () => {
		for (const name of PASSWORD_SCREENS) {
			expect([name, /data-bridge-leaked-use-anyway/.test(componentSource(name))]).toEqual([name, true]);
		}
	});
});

describe('the strength meter never contradicts the rules (TBP-85)', () => {
	it('can be hidden on every screen that sets a password, by the form ([passwordStrength]="false") or the app (strengthMeter: false), shown by default (TBP-1086)', () => {
		for (const name of PASSWORD_SCREENS) {
			const source = componentSource(name);
			expect([name, /passwordStrength = input\(true\)/.test(source)]).toEqual([name, true]);
			const meters = source.match(/<bridge-password-strength\b/g) ?? [];
			const guarded = source.match(/@if \(passwordStrength\(\) && [^{]*strengthMeter !== false\) \{<bridge-password-strength\b/g) ?? [];
			expect([name, guarded.length]).toEqual([name, meters.length]);
		}
	});

	it('is on every screen that sets a password', () => {
		for (const name of PASSWORD_SCREENS) {
			expect([name, /<bridge-password-strength\b/.test(componentSource(name))]).toEqual([name, true]);
		}
	});
});

describe('signing up again at the workspace limit (TBP-87)', () => {
	it('says "You already have an account, so we signed you in", then the usual workspace pick', () => {
		expect(translator()('signup.alreadyHadAccount')).toBe('You already have an account, so we signed you in.');
		const verify = componentSource('verify-email');
		expect(verify).toMatch(/step\.alreadyHadAccount === true/);
		expect(verify).toMatch(/@if \(already\(\)\) \{<bridge-alert variant="info" data-bridge-already-had-account>/);
	});
});
