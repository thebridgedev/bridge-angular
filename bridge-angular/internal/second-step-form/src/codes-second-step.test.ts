import { describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { BridgeError, type SignInStep } from '@nebulr-group/bridge-auth-core';
import { render } from '../../../test/render';
import { componentSource } from '../../../test/source';
import { codeDigits, countdown, recoveryCodesText } from '../../core/src/code-input';
import { codeErrorMessage, codeSpent } from '../../core/src/code-errors';
import { errorMessage, translator } from '../../core/src/i18n';
import { encodeQr, qrPath } from '../../qr-code/src/qr';
import { CodeInput } from '@nebulr-group/bridge-angular/internal/code-input';
import { QrCode } from '@nebulr-group/bridge-angular/internal/qr-code';
import { RecoveryCodes } from '@nebulr-group/bridge-angular/internal/recovery-codes';
import { EmailCodeScreen } from '@nebulr-group/bridge-angular/internal/email-code-screen';
import { SecondStepForm } from './second-step-form.component';

/**
 * Email codes, the second step's ways, the QR code and recovery codes (bridge-svelte's auth/codes-second-step.test.ts;
 * its SignUpForm and Security settings parts are those screens' own).
 */

const source = componentSource;
const t = translator();
const html = async (component: Parameters<typeof render>[0], props: Record<string, unknown>) => {
	TestBed.resetTestingModule();
	return (await render(component, { props })).body;
};

describe('the code field', () => {
	it('keeps the digits of what is typed or pasted, six at most', () => {
		expect(codeDigits('123 456')).toBe('123456');
		expect(codeDigits('Your code: 12-34-56 (valid 10 min)')).toBe('123456');
		expect(codeDigits('12a')).toBe('12');
	});

	it('is one numeric field with the one-time-code hint and its label, drawn as six boxes', async () => {
		const out = await html(CodeInput, { value: '12', label: 'Code from the email', id: 'c1' });
		expect(out).toContain('inputmode="numeric"');
		expect(out).toContain('autocomplete="one-time-code"');
		expect(out).toContain('maxlength="6"');
		expect(out).toMatch(/<label for="c1">Code from the email<\/label>/);
		expect(out.match(/class="bridge-code-slot[ "]/g)).toHaveLength(6);
		expect(out.match(/<input/g)).toHaveLength(1);
		// Angular writes the attributes in its own order: the boxes' holder is hidden from screen readers.
		expect(/<div[^>]*class="bridge-code-slots[^"]*"[^>]*>/.exec(out)?.[0]).toContain('aria-hidden="true"');
	});

	it('counts down the wait for a new code as m:ss', () => {
		expect(countdown(60)).toBe('1:00');
		expect(countdown(42.2)).toBe('0:43');
		expect(countdown(-3)).toBe('0:00');
	});
});

describe('a refused code says why', () => {
	it('wrong with the tries left, expired, too soon, a wrong recovery code', () => {
		const wrong = (left: number) => new BridgeError('invalid', 'x', { code: 'wrong_code', triesLeft: left });
		expect(codeErrorMessage(wrong(3), t)).toBe('Wrong code, 3 tries left.');
		expect(codeErrorMessage(wrong(1), t)).toBe('Wrong code, 1 try left.');
		expect(codeErrorMessage(wrong(0), t)).toBe('This code has expired. Send a new code.');
		expect(codeSpent(wrong(0))).toBe(true);
		expect(codeErrorMessage(new BridgeError('invalid', 'x', { code: 'code_expired' }), t)).toBe('This code has expired. Send a new code.');
		expect(codeErrorMessage(new BridgeError('rate-limited', 'x', { code: 'too_soon', retryAfterSeconds: 42 }), t)).toBe('Wait 42 seconds before asking for a new code.');
		expect(codeErrorMessage(new BridgeError('invalid', 'x', { code: 'wrong_recovery_code' }), t)).toBe('That recovery code is not right, or it was used already.');
		expect(codeErrorMessage(new BridgeError('wrong-device', 'x'), t)).toBe(t('verify.error.wrongDevice'));
	});

	it('an expired password says so, rules that changed keep their own message', () => {
		expect(errorMessage(new BridgeError('forbidden', 'x', { code: 'password_change_required', reason: 'expired' }), t)).toBe("Your password has expired. We've sent you a link to choose a new one.");
		expect(errorMessage(new BridgeError('forbidden', 'x', { code: 'password_change_required' }), t)).toBe(t('login.passwordChange'));
	});

	it('the code screen shows the masked address, the wait and "Wrong email?"', async () => {
		const out = await html(EmailCodeScreen, { email: 'a…@acme.com', verify: async () => undefined, resend: async () => 60, onBack: () => undefined });
		expect(out).toContain('We sent a 6-digit code to a…@acme.com.');
		expect(out).toContain('Wrong email?');
		expect(out).toContain('autocomplete="one-time-code"');
	});
});

describe('the QR code, drawn in the page', () => {
	it('matches a reference encoder module for module (byte mode, level M, mask 2)', () => {
		const reference = ['111111100111101111111', '100000100110101000001', '101110101101101011101', '101110101100101011101', '101110101001101011101', '100000101100101000001', '111111101010101111111', '000000001011100000000', '101111100000101111100', '011101010010100100001', '001100110101010011110', '111010000100000110100', '111010100001010010101', '000000001001111001001', '111111100010101100010', '100000101111111001001', '101110101000100100100', '101110101110100100100', '101110101001010011100', '100000100110000110100', '111111101011010011110'];
		const code = encodeQr('hi', 'M', { mask: 2 });
		expect(code.version).toBe(1);
		expect(code.modules.map((row) => row.map((on) => (on ? '1' : '0')).join(''))).toEqual(reference);
	});

	it('fits an authenticator address in a small version, and draws an SVG path with a quiet zone', async () => {
		const code = encodeQr('otpauth://totp/Acme:alice%40acme.com?secret=JBSWY3DPEHPK3PXP&issuer=Acme');
		expect(code.version).toBe(5);
		expect(code.size).toBe(37);
		const drawn = qrPath(code);
		expect(drawn.viewBox).toBe('0 0 45 45');
		expect(drawn.path.startsWith('M4 4h1v1h-1z')).toBe(true);
		expect(() => encodeQr('x'.repeat(3000))).toThrow(RangeError);
		TestBed.resetTestingModule();
		const svg = (await render(QrCode, { props: { value: 'otpauth://totp/x?secret=A', label: 'QR code for your authenticator app' } })).fixture.nativeElement as HTMLElement;
		expect(svg.outerHTML).toMatch(/role="img"[^>]*aria-label="QR code for your authenticator app"|aria-label="QR code for your authenticator app"[^>]*role="img"/);
	});
});

describe('the second step', () => {
	const step = (extra: Partial<Extract<SignInStep, { next: 'second_step' }>> = {}): Extract<SignInStep, { next: 'second_step' }> => ({
		done: false,
		next: 'second_step',
		method: 'totp',
		methods: ['totp', 'email'],
		phone: '',
		sent: true,
		rememberDays: 30,
		recovery: true,
		verify: async () => ({ done: true }),
		useRecoveryCode: async () => ({ done: true }),
		chooseMethod: async () => ({ done: true }),
		resend: async () => ({ done: true }),
		reset: async () => ({ done: true }),
		...extra,
	});

	it("asks for the authenticator app's code, offers another way and remembering the device", async () => {
		const out = await html(SecondStepForm, { step: step(), onStep: () => undefined });
		expect(out).toContain('data-bridge-second-step-method="totp"');
		expect(out).toContain(t('secondStep.totpIntro'));
		expect(out).toContain('Use another way');
		expect(out).toContain('Remember this device for 30 days');
		// An authenticator app makes its own codes: no "Send a new code".
		expect(out).not.toContain('data-bridge-second-step-resend');
	});

	it('an email code says where it went, and why when texts were not available', async () => {
		const out = await html(SecondStepForm, { step: step({ method: 'email', email: 'a…@acme.com', note: 'texts_unavailable', rememberDays: 0 }), onStep: () => undefined });
		expect(out).toContain('We sent a code to a…@acme.com.');
		expect(out).toContain(t('secondStep.textsUnavailable'));
		expect(out).toContain('data-bridge-second-step-resend');
		expect(out).not.toContain('Remember this device');
	});

	it('setting up an authenticator app shows the QR code and the key to type', async () => {
		const out = await html(SecondStepForm, { step: step({ setup: { secret: 'JBSW Y3DP', uri: 'otpauth://totp/Fake:a?secret=JBSWY3DP' } }), onStep: () => undefined });
		expect(out).toContain('data-bridge-qr');
		expect(out).toContain('JBSW Y3DP');
		expect(out).toContain('Scan the QR code');
	});

	it('the first time, an authenticator app is offered first, with text messages beside it', async () => {
		const setup: Extract<SignInStep, { next: 'second_step_setup' }> = { done: false, next: 'second_step_setup', methods: ['totp', 'sms'], setUp: async () => ({ done: true }), setUpTotp: async () => ({ done: true }) };
		const out = await html(SecondStepForm, { step: setup, onStep: () => undefined });
		expect(out).toContain('data-bridge-second-step-setup="totp"');
		expect(out).toContain('data-bridge-second-step-setup="sms"');
		expect(out).toContain(t('secondStep.chooseSetupIntro'));
	});

	it("an older Bridge's text message keeps the backup code", async () => {
		const out = await html(SecondStepForm, { step: step({ method: 'sms', methods: ['sms'], phone: '+46 •••• 67', rememberDays: 0 }), onStep: () => undefined });
		expect(out).toContain('data-bridge-second-step-backup');
		expect(out).not.toContain('data-bridge-second-step-another');
	});

	it('recovery codes are shown once, with copy, download and print, and Continue waits for "I\'ve saved these"', async () => {
		const out = await html(RecoveryCodes, { codes: ['AAAA-1111', 'BBBB-2222'], t, onDone: () => undefined });
		expect(out).toContain('AAAA-1111');
		for (const action of ['copy', 'download', 'print']) expect(out).toContain(`data-bridge-recovery-${action}`);
		expect(out).toMatch(/data-bridge-recovery-continue[^>]*disabled/);
		expect(recoveryCodesText(['A', 'B'], 'Codes')).toBe('Codes\n\nA\nB\n');
		const form = source('second-step-form');
		expect(form).toContain('next.recoveryCodes');
		expect(form).toContain('chooseMethod(');
		expect(form).toContain('useRecoveryCode(');
	});

	it('holds the sign-in page from the code until the recovery codes or the backup code are saved (TBP-848)', () => {
		const form = source('second-step-form');
		// The page is held before the code goes: the finished step signs in, and the guard hears of it at once.
		expect(form.indexOf("holdSignInPage(true, 'second-step')")).toBeGreaterThan(-1);
		expect(form.indexOf("holdSignInPage(true, 'second-step')")).toBeLessThan(form.indexOf('await action()'));
		expect(form).toContain("holdSignInPage(this.loading() || this.recovery() !== null || this.backup() !== null, 'second-step')");
		// Only the person's Continue lets go and goes on, from both screens.
		expect(form).toContain('[onDone]="savedRecoveryFn"');
		expect(form).toMatch(/savedRecovery\(\): void \{\s*const recovery = this\.recovery\(\);\s*if \(recovery\) this\.savedThen\(recovery\.then\);/);
		expect(form).toContain('(click)="savedBackup()"');
		expect(form).toMatch(/savedBackup\(\): void \{\s*const backup = this\.backup\(\);\s*if \(backup\) this\.savedThen\(backup\.then\);/);
		expect(form).not.toMatch(/recovery && this\.onStep\(|backup && this\.onStep\(/);
	});

	it('shows the recovery codes after a finished setup, and goes on only once they are saved', async () => {
		const went: SignInStep[] = [];
		const finished = { done: true as const, recoveryCodes: ['AAAA-1111', 'BBBB-2222'] };
		TestBed.resetTestingModule();
		const view = await render(SecondStepForm, { props: { step: step({ verify: async () => finished as never }), onStep: (next: SignInStep) => went.push(next) } });
		const field = view.element.querySelector<HTMLInputElement>('input[autocomplete="one-time-code"]')!;
		field.value = '123456';
		field.dispatchEvent(new Event('input'));
		await view.html();
		await new Promise((resolve) => setTimeout(resolve, 0));
		const out = await view.html();
		expect(out).toContain('data-bridge-sign-in-step="recovery-codes"');
		expect(out).toContain('AAAA-1111');
		expect(went).toEqual([]);
	});
});

describe('the forms on an app set to codes', () => {
	it('sign-in offers "Email me a code" on a code app and keeps the link on a link app', () => {
		const form = source('sign-in-form');
		expect(form).toContain("emailConfirmationOf(this.options()) === 'code'");
		expect(form).toContain('getBridge().emailCode.request(');
		expect(form).toContain("codeOffered() ? t()('magicLink.sendCode') : t()('magicLink.send')");
		expect(form).toContain('getBridge().magicLink.start(');
		expect(form).toContain("isPasswordExpired(error) ? 'expired'");
	});

	it('forgot password goes code, then a new password with its checklist, then "Password changed": never signed in', () => {
		const form = source('forgot-password');
		expect(form).toContain('<bridge-email-code-screen');
		expect(form).toContain('<bridge-set-password [token]="resetToken()!"');
		expect(form).toContain("t()('forgot.changedHeading')");
		expect(source('set-password')).toContain('password.set(linkToken, password,');
	});
});
