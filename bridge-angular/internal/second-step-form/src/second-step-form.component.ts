import { ChangeDetectionStrategy, Component, computed, DestroyRef, effect, inject, input, signal } from '@angular/core';
import type { SecondStepMethod, SignInStep } from '@nebulr-group/bridge-auth-core';
import { codeErrorMessage, codeSpent, FieldChecks, fieldValue, holdSignInPage, useTranslator, type BridgeMessages } from '@nebulr-group/bridge-angular/internal/core';
import { Alert } from '@nebulr-group/bridge-angular/internal/alert';
import { AuthFormWrapper } from '@nebulr-group/bridge-angular/internal/auth-form-wrapper';
import { CodeInput } from '@nebulr-group/bridge-angular/internal/code-input';
import { FieldError } from '@nebulr-group/bridge-angular/internal/field-error';
import { PhoneInput } from '@nebulr-group/bridge-angular/internal/phone-input';
import { QrCode } from '@nebulr-group/bridge-angular/internal/qr-code';
import { RecoveryCodes } from '@nebulr-group/bridge-angular/internal/recovery-codes';
import { Spinner } from '@nebulr-group/bridge-angular/internal/spinner';

export type SecondStepWaiting = Extract<SignInStep, { next: 'second_step' } | { next: 'second_step_setup' }>;
type Asking = Extract<SecondStepWaiting, { next: 'second_step' }>;
type SettingUp = Extract<SecondStepWaiting, { next: 'second_step_setup' }>;

const WAY_KEYS = { totp: 'secondStep.way.totp', email: 'secondStep.way.email', sms: 'secondStep.way.sms' } as const;

/**
 * The second step, for an app or a workspace that requires it, or a person who turned it on: the code from the
 * person's authenticator app, or one Bridge sent by email or text message; "Use another way" switches between the ways
 * the person may use and a recovery code; "Remember this device" skips the step here for the app's days. The first
 * time, the person sets a way up: an authenticator app (a QR code drawn in the page, and the key to type) or a phone.
 * After setup the recovery codes (or a text-message setup's backup code) are shown once, and the step that follows goes
 * to `onStep` when the person has saved them. Every sign-in form shows it the same way.
 */
@Component({
	selector: 'bridge-second-step-form',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [Alert, AuthFormWrapper, CodeInput, FieldError, PhoneInput, QrCode, RecoveryCodes, Spinner],
	templateUrl: './second-step-form.component.html',
})
export class SecondStepForm {
	readonly step = input.required<SecondStepWaiting>();
	/** The next step: done, the code again, another way, or the setup. */
	readonly onStep = input.required<(next: SignInStep) => void>();
	readonly messages = input<BridgeMessages | undefined>(undefined);
	/** Classes for the form (bridge-svelte's `class`). */
	readonly klass = input<string | undefined>(undefined, { alias: 'class' });
	/** Inline style for the form (bridge-svelte's `style`). */
	readonly styleText = input<string | undefined>(undefined, { alias: 'style' });

	protected readonly t = useTranslator(() => this.messages());

	/** Shown once after setup, with the step that follows once the person saved it. */
	protected readonly backup = signal<{ code: string; then: SignInStep } | null>(null);
	protected readonly recovery = signal<{ codes: readonly string[]; then: SignInStep } | null>(null);
	protected readonly code = signal('');
	protected readonly phone = signal('');
	protected readonly recoveryInput = signal('');
	protected readonly backupInput = signal('');
	/** What the form shows: the code, the list of other ways, a recovery code, today's backup code, or the phone setup. */
	protected readonly view = signal<'code' | 'ways' | 'recovery' | 'backup' | 'phone'>('code');
	protected readonly remember = signal(false);
	/** True while the phone field holds a number that cannot exist for its country. */
	protected readonly phoneInvalid = signal(false);
	protected readonly loading = signal(false);
	protected readonly failure = signal<string | null>(null);
	protected readonly spent = signal(false);

	protected readonly asking = computed(() => (this.step().next === 'second_step' ? (this.step() as Asking) : null));
	protected readonly settingUp = computed(() => (this.step().next === 'second_step_setup' ? (this.step() as SettingUp) : null));
	/** An older Bridge texts only, and resets a lost phone with the backup code. */
	protected readonly legacyText = computed(() => {
		const asking = this.asking();
		return asking !== null && asking.method === 'sms' && asking.methods.length <= 1 && asking.expiresIn === undefined;
	});
	protected readonly otherWays = computed(() => {
		const asking = this.asking();
		return asking === null ? [] : asking.methods.filter((each) => each !== asking.method);
	});
	protected readonly WAY_KEYS = WAY_KEYS;

	// TBP-1085: each form says under its field what blocks it (never the browser's bubble, never a greyed-out button), and
	// Enter shows the same pressed and busy state as a click.
	private readonly checks = new FieldChecks();
	protected readonly codeProblem = computed(() => this.checks.of('code', this.code()));
	protected readonly phoneProblem = computed(() => this.checks.of('phone', this.phone()));
	protected readonly recoveryProblem = computed(() => this.checks.of('recovery', this.recoveryInput()));
	protected readonly backupProblem = computed(() => this.checks.of('backup', this.backupInput()));

	constructor() {
		// A finished step has signed the person in already, and the guard would move the sign-in page on before the recovery
		// codes (or the backup code) were saved. The page is held from the moment a code is sent until the person has saved
		// them; their Continue lets go and goes on with the step.
		effect(() => holdSignInPage(this.loading() || this.recovery() !== null || this.backup() !== null, 'second-step'));
		inject(DestroyRef).onDestroy(() => holdSignInPage(false, 'second-step'));
	}

	/** Saved: the page is let go, and the step that waited goes on. */
	protected savedThen(then: SignInStep): void {
		this.recovery.set(null);
		this.backup.set(null);
		holdSignInPage(false, 'second-step');
		this.onStep()(then);
	}

	protected async run(action: () => Promise<SignInStep>): Promise<void> {
		if (this.loading()) return;
		this.failure.set(null);
		this.loading.set(true);
		// Held before the code goes, not once the answer is in: signing in tells the guard at once.
		holdSignInPage(true, 'second-step');
		try {
			const next = await action();
			this.code.set('');
			this.recoveryInput.set('');
			this.backupInput.set('');
			this.spent.set(false);
			this.view.set('code');
			if (next.done && next.recoveryCodes !== undefined && next.recoveryCodes.length > 0) this.recovery.set({ codes: next.recoveryCodes, then: next });
			else if (next.done && next.backupCode !== undefined) this.backup.set({ code: next.backupCode, then: next });
			else this.onStep()(next);
		} catch (error) {
			this.failure.set(codeErrorMessage(error, this.t()));
			this.spent.set(codeSpent(error));
			this.code.set('');
		} finally {
			this.loading.set(false);
		}
	}

	private options() {
		return this.remember() ? { remember: true } : {};
	}

	private formOf(event?: Event): HTMLFormElement | null {
		return event?.currentTarget instanceof HTMLFormElement ? event.currentTarget : null;
	}

	protected chooseWay(way: string): void {
		const asking = this.asking();
		if (asking !== null) void this.run(() => asking.chooseMethod(way as SecondStepMethod));
	}

	protected showWays(): void {
		this.failure.set(null);
		this.view.set('ways');
	}

	protected showRecovery(): void {
		this.failure.set(null);
		this.view.set('recovery');
	}

	protected setUpTotp(): void {
		const settingUp = this.settingUp();
		if (settingUp !== null) void this.run(() => settingUp.setUpTotp());
	}

	protected resend(): void {
		const asking = this.asking();
		if (asking !== null) void this.run(() => asking.resend());
	}

	protected readonly savedRecoveryFn = () => this.savedRecovery();

	protected savedRecovery(): void {
		const recovery = this.recovery();
		if (recovery) this.savedThen(recovery.then);
	}

	protected savedBackup(): void {
		const backup = this.backup();
		if (backup) this.savedThen(backup.then);
	}

	protected readonly codeComplete = () => this.submitCode();

	protected submitCode(event?: Event): void {
		event?.preventDefault();
		const asking = this.asking();
		if (asking === null || this.loading() || this.spent()) return;
		const code = this.code();
		if (!this.checks.check(this.formOf(event), { code: code.length === 6 ? undefined : this.t()('form.anyCodeMissing') }, { code })) return;
		void this.run(() => asking.verify(code, this.options()));
	}

	protected submitPhone(event: Event): void {
		event.preventDefault();
		const settingUp = this.settingUp();
		if (settingUp === null || this.loading()) return;
		const phone = this.phone();
		const problem = !phone.trim() ? this.t()('form.phoneMissing') : this.phoneInvalid() ? this.t()('phone.invalid') : undefined;
		if (!this.checks.check(this.formOf(event), { phone: problem }, { phone })) return;
		void this.run(() => settingUp.setUp(phone.trim()));
	}

	protected submitRecovery(event: Event): void {
		event.preventDefault();
		const asking = this.asking();
		if (asking === null || this.loading()) return;
		const form = this.formOf(event);
		this.recoveryInput.set(fieldValue(form, 'recovery') ?? this.recoveryInput());
		const value = this.recoveryInput();
		if (!this.checks.check(form, { recovery: value.trim() ? undefined : this.t()('form.recoveryCodeMissing') }, { recovery: value })) return;
		void this.run(() => asking.useRecoveryCode(value.trim(), this.options()));
	}

	protected submitBackup(event: Event): void {
		event.preventDefault();
		const asking = this.asking();
		if (asking === null || this.loading()) return;
		const form = this.formOf(event);
		this.backupInput.set(fieldValue(form, 'backup') ?? this.backupInput());
		const value = this.backupInput();
		if (!this.checks.check(form, { backup: value.trim() ? undefined : this.t()('form.backupCodeMissing') }, { backup: value })) return;
		void this.run(() => asking.reset(value.trim()));
	}

	protected valueOf(event: Event): string {
		return (event.target as HTMLInputElement).value;
	}

	protected checkedOf(event: Event): boolean {
		return (event.target as HTMLInputElement).checked;
	}
}
