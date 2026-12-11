import { NgTemplateOutlet } from '@angular/common';
import { afterNextRender, ChangeDetectionStrategy, Component, contentChild, DestroyRef, inject, input, signal, TemplateRef } from '@angular/core';
import { readCheckoutReturn, type BillingFacts } from '@nebulr-group/bridge-auth-core';
import { billing, errorMessage, getBridge, readCardSaved, useTranslator } from '@nebulr-group/bridge-angular/internal/core';

// One confirmation per checkout, however many notices are on the page.
let lastConfirmation: { readonly session: string; readonly facts: Promise<BillingFacts> } | null = null;

/** How the checkout went: what an `<ng-template let-outcome>` inside gets. */
export type CheckoutOutcome =
	| { readonly state: 'confirming' }
	| { readonly state: 'success'; readonly planName: string | null }
	| { readonly state: 'failed'; readonly error: string };

/**
 * Confirms a checkout the person just came back from, and says how it went. `<bridge-billing-routes>` shows it on its
 * pages; to land a checkout anywhere else, put it on that page:
 *
 * ```html
 * <bridge-checkout-notice />
 * ```
 *
 * It renders nothing unless the address is a return from checkout. It then confirms the checkout once, shows the
 * outcome, takes the checkout's parameters off the address and fetches the billing facts again. An `<ng-template
 * let-outcome>` inside replaces the text.
 */
@Component({
	selector: 'bridge-checkout-notice',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [NgTemplateOutlet],
	template: `
		@let shown = outcome();
		@if (shown) {
			<div
				class="bridge-checkout-notice"
				[class]="klass()"
				[attr.style]="styleText()"
				data-bridge-checkout-notice
				[attr.data-state]="shown.state"
				[attr.role]="shown.state === 'failed' ? 'alert' : 'status'"
			>
				<svg class="bridge-checkout-notice-icon" width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
					<circle cx="10" cy="10" r="9" stroke="currentColor" stroke-width="1.6" />
					@if (shown.state === 'failed') {
						<path d="M10 5.5v5.5M10 14v.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
					} @else if (shown.state === 'success') {
						<path d="M6 10.2l2.6 2.6L14 7.4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
					}
				</svg>
				<div class="bridge-checkout-notice-body">
					@if (children()) {
						<ng-container [ngTemplateOutlet]="children()!" [ngTemplateOutletContext]="{ $implicit: shown }" />
					} @else if (shown.state === 'confirming') {
						<strong class="bridge-checkout-notice-title">{{ t()('billing.confirmingPayment') }}</strong>
					} @else if (shown.state === 'success') {
						<strong class="bridge-checkout-notice-title">
							{{ shown.planName ? t()('billing.onPlanNow', { plan: shown.planName }) : t()('billing.checkout.newPlanActive') }}
						</strong>
						<span class="bridge-checkout-notice-text">{{ t()('billing.checkout.wentThrough') }}</span>
					} @else {
						<strong class="bridge-checkout-notice-title">{{ t()('billing.paymentNotConfirmed') }}</strong>
						<span class="bridge-checkout-notice-text"> {{ shown.error }} {{ t()('billing.checkout.mayHaveGoneThrough') }} </span>
					}
				</div>
				@if (dismissible() && shown.state !== 'confirming') {
					<button type="button" class="bridge-checkout-notice-close" [attr.aria-label]="t()('billing.dismiss')" (click)="outcome.set(null)">×</button>
				}
			</div>
		}
	`,
})
export class CheckoutNotice {
	/** Show a close button once the outcome is known. @default true */
	readonly dismissible = input(true);
	/** Called once the checkout is confirmed, with the new facts. */
	readonly onConfirmed = input<((facts: BillingFacts) => void) | undefined>(undefined);
	/** Classes for the notice (bridge-svelte's `class`). */
	readonly klass = input<string | undefined>(undefined, { alias: 'class' });
	/** Inline style for the notice (bridge-svelte's `style`). */
	readonly styleText = input<string | undefined>(undefined, { alias: 'style' });

	/** An `<ng-template let-outcome>` inside: replaces the text. */
	protected readonly children = contentChild<TemplateRef<{ $implicit: CheckoutOutcome }>>(TemplateRef);
	protected readonly t = useTranslator(() => undefined);
	protected readonly outcome = signal<CheckoutOutcome | null>(null);

	constructor() {
		let alive = true;
		inject(DestroyRef).onDestroy(() => {
			alive = false;
		});
		afterNextRender(() => {
			const checkout = readCheckoutReturn(location.href);
			// A return from the provider's card page is confirmed by AddCardButton, which says "Card saved".
			if (checkout === null || readCardSaved(location.href) !== null) return;
			this.outcome.set({ state: 'confirming' });
			let confirmation = lastConfirmation;
			const first = confirmation === null || confirmation.session !== checkout.session;
			if (confirmation === null || confirmation.session !== checkout.session) {
				confirmation = { session: checkout.session, facts: getBridge().billing.confirmCheckout(checkout.session) };
				lastConfirmation = confirmation;
			}
			confirmation.facts
				.then(
					(facts) => {
						if (!alive) return;
						this.outcome.set({ state: 'success', planName: facts.plan?.name ?? null });
						this.onConfirmed()?.(facts);
					},
					(error: unknown) => {
						if (alive) this.outcome.set({ state: 'failed', error: errorMessage(error, this.t(), 'error.generic') });
					},
				)
				.finally(() => {
					if (!first) return;
					cleanAddress();
					void billing.refresh();
				});
		});
	}
}

function cleanAddress(): void {
	const url = new URL(location.href);
	url.searchParams.delete('stripe_success');
	url.searchParams.delete('session_id');
	try {
		// Shallow, as bridge-svelte's replaceState: the address changes, the page stays (the router does not navigate).
		window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
	} catch {
		// The address keeps the parameters.
	}
}
