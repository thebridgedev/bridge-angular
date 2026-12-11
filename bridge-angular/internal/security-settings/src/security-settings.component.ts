import { afterNextRender, ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { isBridgeError, type SecondStepMethod, type SecurityStatus } from '@nebulr-group/bridge-auth-core';
import { codeErrorMessage, errorMessage, FieldChecks, getBridge, useTranslator, withRecheck, type BridgeMessages } from '@nebulr-group/bridge-angular/internal/core';
import { Alert } from '@nebulr-group/bridge-angular/internal/alert';
import { Spinner } from '@nebulr-group/bridge-angular/internal/spinner';
import { CodeInput } from '@nebulr-group/bridge-angular/internal/code-input';
import { PhoneInput } from '@nebulr-group/bridge-angular/internal/phone-input';
import { FieldError } from '@nebulr-group/bridge-angular/internal/field-error';
import { QrCode } from '@nebulr-group/bridge-angular/internal/qr-code';
import { RecoveryCodes } from '@nebulr-group/bridge-angular/internal/recovery-codes';
import { ChangePassword } from '@nebulr-group/bridge-angular/internal/change-password';

const WAY_KEYS = { totp: 'secondStep.way.totp', email: 'secondStep.way.email', sms: 'secondStep.way.sms' } as const;

/**
 * The signed-in person's Security settings: two-step verification (whether it is on, the ways set up and which is used
 * first, adding an authenticator app with a QR code drawn in the page or a phone, removing one, turning it on for
 * themselves, new recovery codes, forgetting remembered devices; an authenticator app is the strongest choice) and
 * changing the password. Every change needs a recent sign-in: the person is asked to confirm it is them (the recheck
 * dialog), then the change goes on. The element is bridge-svelte's `<div class="bridge-security">`: `class` and `style`
 * put on it stay on it.
 */
@Component({
	selector: 'bridge-security-settings',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [Alert, Spinner, CodeInput, PhoneInput, FieldError, QrCode, RecoveryCodes, ChangePassword],
	host: { class: 'bridge-security', 'data-bridge-security': '' },
	templateUrl: './security-settings.component.html',
})
export class SecuritySettings {
	/** Heading above two-step verification. @default "Two-step verification"; `null` for none */
	readonly heading = input<string | null | undefined>(undefined);
	/** Show "Change password" under it. @default when the app takes passwords and the person has one */
	readonly showPassword = input<boolean | undefined>(undefined);
	readonly onChange = input<((status: SecurityStatus) => void) | undefined>(undefined);
	readonly onError = input<((error: unknown) => void) | undefined>(undefined);
	readonly messages = input<BridgeMessages | undefined>(undefined);

	protected readonly t = useTranslator(() => this.messages());
	protected readonly WAY_KEYS = WAY_KEYS;

	protected readonly status = signal<SecurityStatus | null>(null);
	protected readonly offered = signal(true);
	protected readonly passwords = signal(false);
	protected readonly busy = signal(false);
	protected readonly failure = signal<string | null>(null);
	/** A wrong or expired code while adding a way: said under the code boxes, not at the top (TBP-1142). */
	protected readonly codeFailure = signal<string | null>(null);
	protected readonly notice = signal<string | null>(null);
	/** What is being added now: the authenticator app (its QR code and key), or a phone (its number, then its code). */
	protected readonly adding = signal<{ kind: 'totp'; secret: string; uri: string } | { kind: 'phone'; sent: boolean; phone: string } | null>(null);
	protected readonly phone = signal('');
	/** True while the phone field holds a number that cannot exist for its country. */
	protected readonly phoneInvalid = signal(false);
	protected readonly code = signal('');
	/** Recovery codes to show once. */
	protected readonly codes = signal<readonly string[] | null>(null);

	protected has(method: SecondStepMethod): boolean {
		return this.status()?.methods.some((each) => each.method === method) === true;
	}

	private fail(error: unknown): void {
		const t = this.t();
		if (isBridgeError(error, 'cancelled')) return;
		if (isBridgeError(error) && error.code === 'set_up_first') this.failure.set(t('security.setUpFirst'));
		// TBP-1143: the last way, where two-step verification is required, stays; the reason, plainly.
		else if (isBridgeError(error) && error.code === 'second_step_required') this.failure.set(t('security.requiredHere'));
		else if (isBridgeError(error) && (error.code === 'wrong_code' || error.code === 'code_expired')) {
			if (this.adding() !== null) this.codeFailure.set(codeErrorMessage(error, t));
			else this.failure.set(codeErrorMessage(error, t));
		} else this.failure.set(errorMessage(error, t));
		this.onError()?.(error);
	}

	private changed(next: SecurityStatus): void {
		this.status.set(next);
		this.onChange()?.(next);
	}

	private async act(action: () => Promise<void>): Promise<void> {
		if (this.busy()) return;
		this.busy.set(true);
		this.failure.set(null);
		this.codeFailure.set(null);
		this.notice.set(null);
		try {
			await action();
		} catch (error) {
			this.fail(error);
		} finally {
			this.busy.set(false);
		}
	}

	constructor() {
		afterNextRender(async () => {
			const bridge = getBridge();
			// Change password only for someone who has one (TBP-1075): a person who signs in with a passkey, by email or a provider has
			// nothing to type as "Current password". An older server, with no answer about the password: as before.
			Promise.all([bridge.signIn.options(), bridge.passkeys.passwordState().catch(() => null)])
				.then(([found, state]) => this.passwords.set(found.methods.includes('password') && state?.set !== false))
				.catch(() => undefined);
			try {
				if (!bridge.security.offered()) {
					this.offered.set(false);
					return;
				}
				this.status.set(await bridge.security.status());
			} catch (error) {
				this.fail(error);
			}
		});
	}

	protected startTotp(): Promise<void> {
		return this.act(async () => {
			const started = await withRecheck(() => getBridge().security.totp.start());
			this.code.set('');
			this.adding.set({ kind: 'totp', secret: started.secret, uri: started.uri });
		});
	}

	// TBP-1085: each form says under its field what blocks it (never the browser's bubble, never a greyed-out button), and
	// Enter shows the same pressed and busy state as a click.
	private readonly checks = new FieldChecks();
	protected readonly codeProblem = computed(() => this.checks.of('code', this.code()));
	protected readonly phoneProblem = computed(() => this.checks.of('phone', this.phone()));
	/** The phone's Add button shows the busy state only while it is the one sending (TBP-1085). */
	protected readonly phoneSending = signal(false);
	private formOf(event?: Event): HTMLFormElement | null {
		return event?.currentTarget instanceof HTMLFormElement ? event.currentTarget : null;
	}

	protected sendPhone(event: Event): Promise<void> | undefined {
		event.preventDefault();
		if (this.busy()) return;
		const t = this.t();
		const phone = this.phone();
		// An empty field, or a number that cannot exist for the chosen country, is caught here, before any code is sent.
		const problem = !phone.trim() ? t('form.phoneMissing') : this.phoneInvalid() ? t('phone.invalid') : undefined;
		if (!this.checks.check(this.formOf(event), { phone: problem }, { phone })) return;
		this.phoneSending.set(true);
		return this.act(async () => {
			const sent = await withRecheck(() => getBridge().security.sms.start(phone.trim()));
			this.code.set('');
			this.adding.set({ kind: 'phone', sent: sent.sent, phone: sent.phone });
		}).finally(() => this.phoneSending.set(false));
	}

	protected confirm(event?: Event): Promise<void> | undefined {
		event?.preventDefault();
		const adding = this.adding();
		if (adding === null || this.busy()) return;
		const code = this.code();
		if (!this.checks.check(this.formOf(event), { code: code.length === 6 ? undefined : this.t()('form.anyCodeMissing') }, { code })) return;
		const kind = adding.kind;
		return this.act(async () => {
			const security = getBridge().security;
			const added = await withRecheck(() => (kind === 'totp' ? security.totp.confirm(code) : security.sms.confirm(code)));
			this.adding.set(null);
			this.phone.set('');
			this.code.set('');
			this.changed(added);
			if (added.recoveryCodes !== undefined) this.codes.set(added.recoveryCodes);
		});
	}

	/** The code boxes' `onComplete`: all six digits are in. */
	protected readonly completed = (): void => void this.confirm();
	/** The recovery codes' `onDone`. */
	protected readonly codesDone = (): void => this.codes.set(null);

	protected useFirst(method: SecondStepMethod): Promise<void> {
		return this.act(async () => this.changed(await withRecheck(() => getBridge().security.change({ first: method }))));
	}
	protected turn(on: boolean): Promise<void> {
		return this.act(async () => this.changed(await withRecheck(() => getBridge().security.change({ on }))));
	}
	protected remove(method: 'totp' | 'sms'): Promise<void> {
		return this.act(async () => this.changed(await withRecheck(() => getBridge().security.remove(method))));
	}
	protected renew(): Promise<void> {
		return this.act(async () => {
			this.codes.set(await withRecheck(() => getBridge().security.newRecoveryCodes()));
			this.changed(await getBridge().security.status());
		});
	}
	protected forget(): Promise<void> {
		return this.act(async () => {
			await withRecheck(() => getBridge().security.forgetDevices());
			this.notice.set(this.t()('security.devicesForgotten'));
			this.changed(await getBridge().security.status());
		});
	}
}
