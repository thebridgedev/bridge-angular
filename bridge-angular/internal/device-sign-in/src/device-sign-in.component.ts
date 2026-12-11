import { afterNextRender, ChangeDetectionStrategy, Component, computed, DestroyRef, inject, input, signal, type TemplateRef } from '@angular/core';
import { Router } from '@angular/router';
import { isBridgeError, readReturnTo, signsInOnHostedPage, type DeviceSignInStarted } from '@nebulr-group/bridge-auth-core';
import { defaultDeviceName, getBridge, isTvLike, peekConfig, useTranslator, type BridgeMessages } from '@nebulr-group/bridge-angular/internal/core';
import { Alert } from '@nebulr-group/bridge-angular/internal/alert';
import { AuthFormWrapper } from '@nebulr-group/bridge-angular/internal/auth-form-wrapper';
import { QrCode } from '@nebulr-group/bridge-angular/internal/qr-code';
import { Spinner } from '@nebulr-group/bridge-angular/internal/spinner';

type Status = 'starting' | 'waiting' | 'stopped' | 'failed' | 'signed-in';

/**
 * "Sign in with your phone" on this screen (TBP-1216): the code view. Shows a short code, a QR code of the address with the
 * code filled in (drawn here, nothing is sent anywhere to draw it), the address, Copy link and Cancel, and waits while the
 * person approves on their phone; then this screen is signed in, as for any sign-in. For TVs and other shared screens, and
 * the sign-in page's "Sign in with your phone" (`/auth/phone` of `<bridge-auth-routes>`).
 *
 *     <bridge-device-sign-in name="Living room TV" />
 *
 * The person approves on the app's code page (`<bridge-device-approval>`, `/auth/device`) or, for an app that signs in on
 * Bridge's hosted page, on Bridge's. The app switches phone sign-in on in Bridge (Authentication › Login); off, this says so.
 * Built on auth-core's `deviceSignIn.start({ name, page })`. The element is bridge-svelte's `<div class="bridge-device-sign-in">`:
 * a `class` or `style` on it lands there.
 */
@Component({
	selector: 'bridge-device-sign-in',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [Alert, AuthFormWrapper, QrCode, Spinner],
	host: { class: 'bridge-device-sign-in', '[class.bridge-device-sign-in-large]': 'big()', '[attr.data-bridge-device-sign-in]': 'status()' },
	template: `
		@if (status() === 'signed-in' && !onSignedIn()) {
			<bridge-auth-form-wrapper [heading]="email() === null ? t()('phone.signedIn') : t()('phone.signedInAs', { email: email() ?? '' })">
				<p class="bridge-step-desc">{{ t()('phone.signedInNote', { device: shownName() }) }}</p>
				<button type="button" class="bridge-btn bridge-btn-primary" data-bridge-device-sign-in-continue (click)="goOn()">{{ t()('phone.continue') }}</button>
			</bridge-auth-form-wrapper>
		} @else {
			<bridge-auth-form-wrapper [heading]="heading() === undefined ? t()('phone.heading') : heading()" [headingSnippet]="headingSnippet()">
				@if (status() === 'starting' || status() === 'signed-in') {
					<div class="bridge-auth-settling" role="status"><bridge-spinner [size]="24" /><span>{{ t()('phone.starting') }}</span></div>
				} @else if (status() === 'waiting' && started()) {
					<p class="bridge-step-desc" data-bridge-device-sign-in-intro>{{ intro()[0] }}<strong class="bridge-device-address" data-bridge-device-sign-in-address>{{ readable(started()!.url) }}</strong>{{ intro()[1] ?? '' }}</p>
					<div class="bridge-device-pair">
						<div class="bridge-device-big-code" [attr.aria-label]="t()('device.codeLabel')" data-bridge-device-sign-in-code>{{ started()!.code }}</div>
						<bridge-qr-code [value]="started()!.urlWithCode" [label]="t()('phone.qrLabel')" [size]="big() ? 240 : 176" />
					</div>
					<p class="bridge-device-until">{{ t()('phone.until', { time: until(started()!.expiresAt) }) }}</p>
					<div class="bridge-device-actions">
						<button type="button" class="bridge-btn bridge-btn-secondary" data-bridge-device-sign-in-copy (click)="copy(started()!.urlWithCode)">{{ copied() ? t()('phone.copied') : t()('phone.copy') }}</button>
						<button type="button" class="bridge-btn bridge-btn-secondary" data-bridge-device-sign-in-cancel (click)="cancel()">{{ t()('phone.cancel') }}</button>
					</div>
					<div class="bridge-device-waiting" role="status"><bridge-spinner [size]="16" /><span>{{ t()('phone.waiting') }}</span></div>
				} @else {
					@if (status() === 'failed' && failure()) {<bridge-alert variant="error">{{ failure() }}</bridge-alert>}
					@if (status() === 'stopped') {<p class="bridge-step-desc" data-bridge-device-sign-in-stopped>{{ t()('phone.stopped') }}</p>}
					<button type="button" class="bridge-btn bridge-btn-primary" data-bridge-device-sign-in-again (click)="start()">{{ t()('phone.again') }}</button>
				}
				@if (onUseEmail()) {
					<div class="bridge-form-footer"><button type="button" class="bridge-link" data-bridge-device-sign-in-email (click)="onUseEmail()!()">{{ t()('phone.useEmail') }}</button></div>
				}
			</bridge-auth-form-wrapper>
		}
	`,
})
export class DeviceSignIn {
	/**
	 * The name this screen gives itself, shown on the phone's approval and in the person's connected devices.
	 * @default the browser and computer, "Chrome on Mac" (a TV by its kind, "Samsung TV")
	 */
	readonly name = input<string | undefined>(undefined);
	/** The app's code page. @default `<origin><authBase>/device`; Bridge's hosted page for an app that signs in there */
	readonly page = input<string | undefined>(undefined);
	/** The TV-like layout: bigger code and QR code, side by side. @default whether the screen is TV-like (no mouse or touch, large) */
	readonly large = input<boolean | undefined>(undefined);
	/** Heading text. @default "Sign in with your phone"; `null` for none */
	readonly heading = input<string | null | undefined>(undefined);
	readonly headingSnippet = input<TemplateRef<unknown> | null | undefined>();
	/** Shows "Use email instead" when given, and is called when it is pressed. */
	readonly onUseEmail = input<(() => void) | undefined>(undefined);
	/** Called once signed in, instead of the "Signed in as …" screen. @default that screen, whose Continue goes where the sign-in page would */
	readonly onSignedIn = input<(() => void) | undefined>(undefined);
	readonly messages = input<BridgeMessages | undefined>(undefined);

	protected readonly t = useTranslator(() => this.messages());
	private readonly config = peekConfig();
	private readonly router = inject(Router);

	protected readonly status = signal<Status>('starting');
	protected readonly started = signal<DeviceSignInStarted | null>(null);
	protected readonly failure = signal<string | null>(null);
	protected readonly email = signal<string | null>(null);
	protected readonly copied = signal(false);
	private readonly tvLike = signal(false);
	protected readonly shownName = signal('');
	private destroyed = false;

	protected readonly big = computed(() => this.large() ?? this.tvLike());
	/** The address as the person reads it: no scheme, no query. */
	protected readonly readable = (url: string) => url.replace(/^https?:\/\//, '').replace(/[?#].*$/, '');
	protected readonly until = (date: Date) => date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
	protected readonly intro = computed(() => this.t()('phone.intro', { address: '\u0000' }).split('\u0000'));

	constructor() {
		afterNextRender(() => {
			this.tvLike.set(isTvLike());
			const t = this.t();
			this.shownName.set(this.name() ?? defaultDeviceName(navigator.userAgent, (browser, system) => t('phone.deviceName', { browser, system })));
			void this.start();
		});
		inject(DestroyRef).onDestroy(() => {
			this.destroyed = true;
			this.started()?.cancel();
		});
	}

	private plain(error: unknown): string {
		const t = this.t();
		if (isBridgeError(error)) {
			if (error.kind === 'cancelled') return t('phone.denied');
			if (error.kind === 'flow-expired') return t('phone.expired');
			if (error.kind === 'not-offered') return t('phone.off');
		}
		return t('phone.failed');
	}

	/** The approval page: the app's own, unless it signs in on Bridge's hosted page (auth-core's default then). */
	private async codePage(): Promise<string | undefined> {
		const page = this.page();
		if (page !== undefined) return page;
		if (this.config?.hosted) return undefined;
		try {
			if (signsInOnHostedPage(await getBridge().signIn.options())) return undefined;
		} catch {
			// The options could not be read: the app's own page, which every `<bridge-auth-routes>` app has.
		}
		return `${location.origin}${this.config?.authBase ?? '/auth'}/device`;
	}

	protected async start(): Promise<void> {
		this.failure.set(null);
		this.copied.set(false);
		this.status.set('starting');
		const shownName = this.shownName();
		try {
			const bridge = getBridge();
			const s = await bridge.deviceSignIn.start({ name: shownName, page: await this.codePage() });
			if (this.destroyed) return s.cancel();
			this.started.set(s);
			this.status.set('waiting');
			await s.wait();
			const session = bridge.session.get();
			this.email.set(session.status === 'signed-in' ? (session.user.email ?? null) : null);
			this.status.set('signed-in');
			this.onSignedIn()?.();
		} catch (error) {
			if (this.status() === 'stopped' || this.destroyed) return;
			this.failure.set(this.plain(error));
			this.status.set('failed');
		} finally {
			this.started.set(null);
		}
	}

	protected cancel(): void {
		this.status.set('stopped');
		this.started()?.cancel();
	}

	protected async copy(text: string): Promise<void> {
		try {
			await navigator.clipboard.writeText(text);
			this.copied.set(true);
		} catch {
			this.copied.set(false);
		}
	}

	protected goOn(): void {
		const back = readReturnTo(location.href, this.config?.returnToParam);
		void this.router.navigateByUrl(back ?? this.config?.afterSignIn ?? '/');
	}
}
