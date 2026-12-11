import { describe, expect, it } from 'vitest';
import { componentSource } from '../../../test/source';
import { carryEmail, takeCarriedEmail } from '../../core/src/carry';

/** bridge-svelte's core/carry.test.ts: the email carried from sign-in to Forgot password. */

describe('the email carried from sign-in to Forgot password', () => {
	it('is handed over once, trimmed, and then gone', () => {
		carryEmail('  anna@acme.test ');
		expect(takeCarriedEmail()).toBe('anna@acme.test');
		expect(takeCarriedEmail()).toBe('');
	});

	it('is empty when nothing was typed, or when Forgot password is opened directly', () => {
		carryEmail('   ');
		expect(takeCarriedEmail()).toBe('');
		expect(takeCarriedEmail()).toBe('');
	});

	it('the newest email wins', () => {
		carryEmail('first@acme.test');
		carryEmail('second@acme.test');
		expect(takeCarriedEmail()).toBe('second@acme.test');
	});

	it('is wired: the sign-in link carries it, Forgot password takes it, and no address has an email in it', () => {
		const signIn = componentSource('sign-in-form');
		const forgot = componentSource('forgot-password');
		expect(signIn).toMatch(/data-bridge-forgot-link \(click\)="carryEmail\(\)"/);
		expect(signIn).toMatch(/protected readonly carryEmail = \(\) => carryEmail\(this\.email\(\)\);/);
		expect(signIn).not.toMatch(/forgot-password[^`'"]*[?&]email/);
		expect(forgot).toMatch(/this\.email\.set\(preview === undefined \? takeCarriedEmail\(\) : ''\)/);
		expect(forgot).not.toMatch(/searchParams|location\.search|ActivatedRoute|router\.url/);
	});
});
