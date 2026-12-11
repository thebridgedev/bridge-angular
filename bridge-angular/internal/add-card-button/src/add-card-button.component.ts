import { afterNextRender, ChangeDetectionStrategy, Component, computed, DestroyRef, inject, input, signal } from '@angular/core';
import { billing, canManageBilling, errorMessage, getBridge, payerDetails, readCardSaved, startCardSetup, useTranslator } from '@nebulr-group/bridge-angular/internal/core';
import { Alert } from '@nebulr-group/bridge-angular/internal/alert';

// One confirmation per return, however many buttons are on the page.
let lastConfirmation: { readonly session: string; readonly done: Promise<unknown> } | null = null;

/**
 * "Add a card" (TBP-1016): for a workspace waiting for a card (it pays by card, and none is saved yet). Opens the
 * payment provider's own card page, which returns here; the card is then confirmed with Bridge and the page says so.
 * Renders only for a person with the `billingManage` flag, and only while the workspace waits for a card. Put your own
 * text inside to replace the button's.
 */
@Component({
	selector: 'bridge-add-card-button',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [Alert],
	template: `
		@if (canManage()) {
			@if (failure()) {
				<bridge-alert variant="error">{{ failure() }}</bridge-alert>
			}
			@if (outcome() === 'confirming') {
				<bridge-alert variant="info" data-bridge-add-card-outcome="confirming">{{ t()('billing.card.saving') }}</bridge-alert>
			} @else if (outcome() === 'saved') {
				<bridge-alert variant="success" data-bridge-add-card-outcome="saved">{{ t()('billing.card.saved') }}</bridge-alert>
			}
			@if (waiting() && outcome() === null) {
				<button
					type="button"
					class="bridge-btn-secondary bridge-billing-portal-btn"
					[class]="klass()"
					[attr.style]="styleText()"
					data-bridge-add-card
					[attr.data-loading]="opening()"
					[disabled]="opening()"
					(click)="addCard()"
				>
					<ng-content>{{ label() ?? t()('billing.card.add') }}</ng-content>
				</button>
			}
		}
	`,
})
export class AddCardButton {
	/** The button text. @default 'Add a card', in the screen's language */
	readonly label = input<string | undefined>(undefined);
	/** Classes for the button (bridge-svelte's `class`). */
	readonly klass = input<string | undefined>(undefined, { alias: 'class' });
	/** Inline style for the button (bridge-svelte's `style`). */
	readonly styleText = input<string | undefined>(undefined, { alias: 'style' });

	protected readonly t = useTranslator(() => undefined);
	protected readonly canManage = canManageBilling();
	protected readonly waiting = computed(() => payerDetails().value?.paysBy?.method === 'card_pending');
	protected readonly opening = signal(false);
	protected readonly failure = signal<string | null>(null);
	protected readonly outcome = signal<'confirming' | 'saved' | null>(null);

	constructor() {
		let alive = true;
		inject(DestroyRef).onDestroy(() => {
			alive = false;
		});
		// Back from the provider's card page: confirm the card with Bridge, once.
		afterNextRender(() => {
			const saved = readCardSaved(location.href);
			if (saved === null) return;
			this.outcome.set('confirming');
			const first = lastConfirmation === null || lastConfirmation.session !== saved.session;
			if (first) lastConfirmation = { session: saved.session, done: getBridge().billing.confirmCheckout(saved.session) };
			lastConfirmation!.done
				.then(
					() => {
						if (alive) this.outcome.set('saved');
					},
					(error: unknown) => {
						if (!alive) return;
						this.outcome.set(null);
						this.failure.set(errorMessage(error, this.t(), 'error.generic'));
					},
				)
				.finally(() => {
					if (!first) return;
					cleanAddress();
					void payerDetails.refresh();
					void billing.refresh();
				});
		});
	}

	protected async addCard(): Promise<void> {
		if (this.opening()) return;
		this.opening.set(true);
		this.failure.set(null);
		try {
			const { url } = await startCardSetup(location.href);
			window.location.assign(url);
		} catch (error) {
			this.failure.set(errorMessage(error, this.t(), 'error.generic'));
			this.opening.set(false);
		}
	}
}

function cleanAddress(): void {
	const url = new URL(location.href);
	url.searchParams.delete('stripe_card_saved');
	url.searchParams.delete('session_id');
	try {
		// Shallow, as bridge-svelte's replaceState: the address changes, the page stays (the router does not navigate).
		window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
	} catch {
		// The address keeps the parameters.
	}
}
