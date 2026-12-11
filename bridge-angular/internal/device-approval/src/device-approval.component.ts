import { afterNextRender, ChangeDetectionStrategy, Component, input, signal, type TemplateRef } from '@angular/core';
import { isBridgeError, type DeviceSignInAsk } from '@nebulr-group/bridge-auth-core';
import { errorMessage, getBridge, useTranslator, type BridgeMessages } from '@nebulr-group/bridge-angular/internal/core';
import { Alert } from '@nebulr-group/bridge-angular/internal/alert';
import { AuthFormWrapper } from '@nebulr-group/bridge-angular/internal/auth-form-wrapper';
import { Spinner } from '@nebulr-group/bridge-angular/internal/spinner';

/**
 * Sign-in on a device such as a TV, approved here: the page a device's QR code or address opens (`/auth/device`, with
 * `?code=` when scanned). The signed-in person types the code the device shows (or finds it filled in), sees
 * "“Living room TV” wants to sign in as you" with the code and the warning to approve only a code they started, and
 * allows or denies it in their own session. Signed out, the auth routes send them to sign in first and back here.
 * The device waits with auth-core's `deviceSignIn.start({ name, page })`.
 */
@Component({
	selector: 'bridge-device-approval',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [Alert, AuthFormWrapper, Spinner],
	template: `
		@if (answered() !== null) {
			<bridge-auth-form-wrapper [heading]="answered() === 'approved' ? t()('device.approvedHeading') : t()('device.deniedHeading')" [class]="klass()" [attr.style]="styleText()" [attr.data-bridge-device-approval]="answered()">
				<bridge-alert [variant]="answered() === 'approved' ? 'success' : 'info'">{{ answered() === 'approved' ? t()('device.approved') : t()('device.denied') }}</bridge-alert>
			</bridge-auth-form-wrapper>
		} @else if (ask(); as ask) {
			<bridge-auth-form-wrapper [heading]="ask.name === null ? t()('device.asksUnnamed') : t()('device.asks', { device: ask.name })" [class]="klass()" [attr.style]="styleText()" data-bridge-device-approval="ask">
				@if (failure()) {<bridge-alert variant="error">{{ failure() }}</bridge-alert>}
				<p class="bridge-device-code" data-bridge-device-code>{{ t()('device.code', { code: ask.code }) }}</p>
				<p class="bridge-device-warning" role="note" data-bridge-device-warning>{{ t()('device.warning') }}</p>
				<div class="bridge-device-actions">
					<button type="button" class="bridge-btn bridge-btn-primary" data-bridge-device-allow [disabled]="busy()" (click)="answer(true)">
						@if (busy()) {<bridge-spinner [size]="16" />}
						{{ t()('device.allow') }}
					</button>
					<button type="button" class="bridge-btn bridge-btn-secondary" data-bridge-device-deny [disabled]="busy()" (click)="answer(false)">{{ t()('device.deny') }}</button>
				</div>
			</bridge-auth-form-wrapper>
		} @else {
			<bridge-auth-form-wrapper [heading]="heading() === undefined ? t()('device.heading') : heading()" [headingSnippet]="headingSnippet()" [description]="t()('device.intro')" [class]="klass()" [attr.style]="styleText()" data-bridge-device-approval="code">
				@if (failure()) {<bridge-alert variant="error">{{ failure() }}</bridge-alert>}
				<form novalidate (submit)="open($event)">
					<div class="bridge-form-group">
						<label for="bridge-device-code">{{ t()('device.codeLabel') }}</label>
						<input
							id="bridge-device-code"
							name="code"
							type="text"
							inputmode="text"
							autocomplete="one-time-code"
							autocapitalize="characters"
							spellcheck="false"
							placeholder="XXXX-XXXX"
							maxlength="12"
							required
							[value]="code()"
							(input)="code.set($any($event.target).value)"
							[disabled]="busy()"
							data-bridge-device-code-input
						/>
					</div>
					<button type="submit" class="bridge-btn bridge-btn-primary" [disabled]="busy()" data-bridge-device-continue>
						@if (busy()) {<bridge-spinner [size]="16" />}
						{{ t()('device.continue') }}
					</button>
				</form>
			</bridge-auth-form-wrapper>
		}
	`,
})
export class DeviceApproval {
	readonly heading = input<string | null | undefined>(undefined);
	readonly headingSnippet = input<TemplateRef<unknown> | null | undefined>();
	/** The code to start with. Default: the page address's `code`. */
	readonly code_ = input<string | undefined>(undefined, { alias: 'code' });
	/** Called once the person answered: `true` allowed, `false` denied. */
	readonly onAnswer = input<((approved: boolean) => void) | undefined>(undefined);
	readonly messages = input<BridgeMessages | undefined>(undefined);
	/** Classes for the form's element (bridge-svelte's `class`). */
	readonly klass = input<string | undefined>(undefined, { alias: 'class' });
	/** Inline style for the form's element (bridge-svelte's `style`). */
	readonly styleText = input<string | undefined>(undefined, { alias: 'style' });

	protected readonly t = useTranslator(() => this.messages());
	protected readonly code = signal('');
	protected readonly ask = signal<DeviceSignInAsk | null>(null);
	protected readonly busy = signal(false);
	protected readonly failure = signal<string | null>(null);
	protected readonly answered = signal<'approved' | 'denied' | null>(null);

	/** As the device shows it: letters only, upper case, a hyphen after the fourth. */
	private tidy(value: string): string {
		const letters = value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 8);
		return letters.length > 4 ? `${letters.slice(0, 4)}-${letters.slice(4)}` : letters;
	}

	constructor() {
		afterNextRender(() => {
			const fromAddress = this.code_() ?? new URL(location.href).searchParams.get('code') ?? '';
			this.code.set(this.tidy(fromAddress));
			// Scanned: the code is filled in, so the question comes at once; the answer is still the person's own tap.
			if (this.code().length === 9) void this.open();
		});
	}

	protected async open(event?: Event): Promise<void> {
		event?.preventDefault();
		if (this.busy()) return;
		this.failure.set(null);
		const t = this.t();
		if (this.tidy(this.code()).length !== 9) {
			this.failure.set(t('device.invalid'));
			return;
		}
		this.busy.set(true);
		try {
			this.ask.set(await getBridge().deviceSignIn.open(this.tidy(this.code())));
		} catch (error) {
			this.failure.set(isBridgeError(error) && error.kind === 'link-invalid' ? t('device.invalid') : errorMessage(error, t));
		} finally {
			this.busy.set(false);
		}
	}

	protected async answer(approve: boolean): Promise<void> {
		const ask = this.ask();
		if (this.busy() || ask === null) return;
		this.busy.set(true);
		this.failure.set(null);
		try {
			if (approve) await ask.approve();
			else await ask.deny();
			this.answered.set(approve ? 'approved' : 'denied');
			this.onAnswer()?.(approve);
		} catch (error) {
			this.failure.set(errorMessage(error, this.t()));
		} finally {
			this.busy.set(false);
		}
	}
}
