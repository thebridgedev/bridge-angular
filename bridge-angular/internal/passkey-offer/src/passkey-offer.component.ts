import { afterNextRender, ChangeDetectionStrategy, Component, input, signal } from '@angular/core';
import { getBridge, showNotice, useTranslator, type BridgeMessages } from '@nebulr-group/bridge-angular/internal/core';
import { Alert } from '@nebulr-group/bridge-angular/internal/alert';
import { AuthFormWrapper } from '@nebulr-group/bridge-angular/internal/auth-form-wrapper';
import { Spinner } from '@nebulr-group/bridge-angular/internal/spinner';

/**
 * Offers a passkey at the right moment (TBP-536): right after a sign-in another way, before the person goes on into
 * the app. Bridge decides whether to (`passkeys.offer()`): never after a passkey or company sign-in, nor to someone who
 * has one, nor after "Don't ask again", nor within 30 days of "Not now". Where the browser can, and the sign-in was a
 * password, the browser makes one on its own first (automatic creation) and the page only says so. Nothing here ever
 * stops the sign-in: whatever fails, the person goes on.
 *
 * Used by the sign-in form and the sign-in link page; usable on its own after a sign-in:
 * `<bridge-passkey-offer [onDone]="…" />`.
 */
@Component({
	selector: 'bridge-passkey-offer',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [Alert, AuthFormWrapper, Spinner],
	template: `
		@if (view() === 'checking' || view() === 'working') {
			<bridge-auth-form-wrapper [heading]="null" [class]="klass()" [attr.style]="styleText()" [attr.data-bridge-passkey-offer]="view()">
				<div class="bridge-center"><bridge-spinner [size]="24" /></div>
			</bridge-auth-form-wrapper>
		} @else if (view() === 'offer') {
			<bridge-auth-form-wrapper [heading]="t()('passkey.offerHeading')" [description]="t()('passkey.offerText')" [class]="klass()" [attr.style]="styleText()" data-bridge-passkey-offer="offer">
				<button type="button" class="bridge-btn bridge-btn-primary" data-bridge-passkey-offer-create (click)="create()">{{ t()('passkey.create') }}</button>
				<!-- TBP-1129: two answers that read as two, a dot between them, each an easy tap. -->
				<div class="bridge-form-footer bridge-offer-answers">
					<button type="button" class="bridge-link" data-bridge-passkey-offer-later (click)="answer('later')">{{ t()('passkey.offerLater') }}</button>
					<span class="bridge-offer-sep" aria-hidden="true">·</span>
					<button type="button" class="bridge-link" data-bridge-passkey-offer-never (click)="answer('never')">{{ t()('passkey.offerNever') }}</button>
				</div>
			</bridge-auth-form-wrapper>
		} @else {
			<bridge-auth-form-wrapper [heading]="null" [class]="klass()" [attr.style]="styleText()" [attr.data-bridge-passkey-offer]="view()">
				<bridge-alert variant="info">{{ t()('passkey.offerFailed') }}</bridge-alert>
				<button type="button" class="bridge-btn bridge-btn-primary" data-bridge-passkey-offer-continue (click)="done()">{{ t()('passkey.offerContinue') }}</button>
			</bridge-auth-form-wrapper>
		}
	`,
})
export class PasskeyOffer {
	/** Called once the person goes on: offered and answered, made, or nothing to offer. */
	readonly onDone = input.required<() => void>();
	readonly messages = input<BridgeMessages | undefined>(undefined);
	/** Classes for the form (bridge-svelte's `class`). */
	readonly klass = input<string | undefined>(undefined, { alias: 'class' });
	/** Inline style for the form (bridge-svelte's `style`). */
	readonly styleText = input<string | undefined>(undefined, { alias: 'style' });

	protected readonly t = useTranslator(() => this.messages());
	protected readonly view = signal<'checking' | 'offer' | 'working' | 'failed'>('checking');
	private finished = false;

	constructor() {
		afterNextRender(() => void this.mount());
	}

	private async mount(): Promise<void> {
		const passkeys = getBridge().passkeys;
		const offer = await passkeys.offer();
		if (offer.automatic && (await passkeys.addAutomatically()) !== null) {
			// Saved: said as a notice where the person goes on to, not a page of its own (TBP-1055).
			showNotice(this.t()('passkey.automaticDone'));
			this.done();
			return;
		}
		if (offer.offer) this.view.set('offer');
		else this.done();
	}

	protected done(): void {
		if (this.finished) return;
		this.finished = true;
		this.onDone()();
	}

	protected async create(): Promise<void> {
		this.view.set('working');
		try {
			await getBridge().passkeys.add();
			showNotice(this.t()('passkey.offerDone'));
			this.done();
		} catch {
			// A closed dialog, a device that has one, anything: the person goes on, told that none was made.
			this.view.set('failed');
		}
	}

	protected async answer(action: 'later' | 'never'): Promise<void> {
		this.view.set('working');
		try {
			await getBridge().passkeys.answerOffer(action);
		} catch {
			// Not kept: asked again next time, which is no harm.
		}
		this.done();
	}
}
