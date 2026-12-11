import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BridgeError } from '@nebulr-group/bridge-auth-core';
import { componentSource } from '../../../test/source';
import { errorMessage, translator } from '../../core/src/i18n';

/**
 * bridge-svelte's core/login-security.test.ts, the SignInForm, LeakedPasswordStep, SetPassword and SocialButtons parts
 * (the sign-up, verify-email, hosted sign-in and invite parts are those entries' own).
 */

const sourceOf = componentSource;

describe("the suspended message names the app's own support contact (TBP-84)", () => {
	it('the sign-in form shows it with the suspended message, and only then', () => {
		const form = sourceOf('sign-in-form');
		expect(form).toMatch(/this\.failureKind\(\) === 'suspended' \? supportLink\(this\.options\(\)\?\.supportContact\)/);
		expect(form).toMatch(/data-bridge-support-contact/);
	});
});

describe('the invisible bot check (TBP-83)', () => {
	it("runs on the sign-up form of one's own only: never on social or company sign-in, nor the sign-in form", () => {
		for (const name of ['social-buttons', 'provider-buttons', 'sign-in-form']) {
			expect([name, /BotCheck|bridge-bot-check|turnstile/i.test(sourceOf(name))]).toEqual([name, false]);
		}
		// Cloudflare's address is in one place only, among these entries and core.
		const root = join(process.cwd(), 'internal');
		const mine = ['bot-check', 'social-buttons', 'provider-buttons', 'sign-in-form', 'core'];
		const loading: string[] = [];
		for (const entry of mine) {
			for (const file of readdirSync(join(root, entry, 'src'))) {
				if (!file.endsWith('.ts') || file.endsWith('.test.ts')) continue;
				if (readFileSync(join(root, entry, 'src', file), 'utf8').includes('challenges.cloudflare.com')) loading.push(`${entry}/${file}`);
			}
		}
		expect(loading).toEqual(['core/login-security.ts']);
	});
});

describe('leaked passwords (TBP-85)', () => {
	it('on Warn offers to use it anyway; on Refuse says choose another', () => {
		const t = translator();
		expect(errorMessage(new BridgeError('password-leaked', 'x', { leakedPasswords: 'warn' }), t)).toBe('This password has appeared in a public data leak. Choose another, or use it anyway.');
		expect(errorMessage(new BridgeError('password-leaked', 'x', { leakedPasswords: 'refuse' }), t)).toBe('This password has appeared in a public data leak. Choose another.');
		expect(errorMessage(new BridgeError('password-change-required', 'x', { code: 'leaked_password' }), t)).toBe(t('login.leaked.refuse'));
		expect(/data-bridge-leaked-use-anyway/.test(sourceOf('set-password'))).toBe(true);
	});

	it('after signing in: on Warn a change step with "Not now", on Refuse the link to set a new password', () => {
		const form = sourceOf('sign-in-form');
		expect(form).toMatch(/step\.done && step\.passwordLeaked === true/);
		expect(form).toMatch(/isBridgeError\(error, 'password-change-required'\)/);
		const step = sourceOf('leaked-password-step');
		expect(step).toMatch(/password\.forgot\(this\.email\(\)\)/);
		expect(step).toMatch(/@if \(mode\(\) === 'warn'\) \{[\s\S]*data-bridge-leaked-not-now/);
		// On an app set to codes (TBP-70), the emailed code is typed on the step, then the new password chosen there.
		expect(step).toMatch(/if \(step !== undefined\) this\.codeStep\.set\(step\);/);
		expect(step).toMatch(/<bridge-email-code-screen[\s\S]*data-bridge-leaked-code/);
		expect(step).toMatch(/<bridge-set-password \[token\]="resetToken\(\)!"[\s\S]*data-bridge-leaked-choose/);
	});
});

describe('the strength meter never contradicts the rules (TBP-85)', () => {
	it('can be hidden on the set-password screen, by the form (passwordStrength false) or the app (strengthMeter: false), shown by default (TBP-1086)', () => {
		const source = sourceOf('set-password');
		expect(/readonly passwordStrength = input\(true\)/.test(source)).toBe(true);
		const meters = source.match(/<bridge-password-strength\b/g) ?? [];
		const guarded = source.match(/@if \(passwordStrength\(\) && [^{]*strengthMeter !== false\) \{<bridge-password-strength\b/g) ?? [];
		expect(guarded.length).toBe(meters.length);
	});

	it('is on the set-password screen', () => {
		expect(/<bridge-password-strength\b/.test(sourceOf('set-password'))).toBe(true);
	});
});
