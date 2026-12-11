import { ChangeDetectionStrategy, Component, computed, DestroyRef, effect, inject, signal, untracked } from '@angular/core';
import { billing, canManageBilling, errorMessage, formatDate, getBridge, plans, subscriptionMeta, useTranslator, watchPayment } from '@nebulr-group/bridge-angular/internal/core';
import { Alert } from '@nebulr-group/bridge-angular/internal/alert';
import { Spinner } from '@nebulr-group/bridge-angular/internal/spinner';
import { BillingPortalButton } from '@nebulr-group/bridge-angular/internal/billing-portal-button';
import { SubscriptionStatus } from '@nebulr-group/bridge-angular/internal/subscription-status';

/** After this long a payment still not confirmed is probably waiting for the payer's bank. */
const SLOW_MS = 45_000;

/**
 * The current-plan box: the plan, when it renews or ends, and what is on its way, so nothing about a change is left to
 * a message that goes away.
 *
 * - a downgrade that waits for the end of the period: "Pro until 24 Dec 2026, then Free", with a button to keep the plan;
 * - an upgrade that waits for its payment: "Upgrading to Mega…" with a spinner until the payment is confirmed (read
 *   again from Bridge every few seconds, and at once on a live update), then "You're on Mega now"; when the bank wants
 *   the payer to confirm, or the payment fails, it says so and gives one button;
 * - everything else: the plan's name, its status and its renewal or end date.
 *
 * `<bridge-billing-routes>` shows it on the subscription page. Facts only: the buttons are for people with the
 * `billingManage` flag.
 *
 * The element is bridge-svelte's `<div class="bridge-billing-summary" data-bridge-billing-summary>`; a `class` or
 * `style` on it stays.
 */
@Component({
	selector: 'bridge-current-plan',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [Alert, Spinner, BillingPortalButton, SubscriptionStatus],
	host: {
		class: 'bridge-billing-summary',
		'data-bridge-billing-summary': '',
		'[attr.data-change]': "scheduled() ? 'scheduled' : upgrading() ? 'upgrading' : arrived() ? 'arrived' : 'none'",
	},
	template: `
		@let plan = facts()?.plan;
		<div class="bridge-billing-summary-plan">
			<span class="bridge-billing-label">{{ t()('billing.current.label') }}</span>
			<bridge-subscription-status class="bridge-billing-summary-status" />
			@if (scheduled() && plan) {
				<span class="bridge-billing-summary-meta" data-bridge-billing-scheduled>
					{{
						until()
							? t()('billing.current.scheduledUntil', { plan: plan.name, date: until()!, next: nameOf(scheduled()!.plan) })
							: t()('billing.current.scheduled', { plan: plan.name, next: nameOf(scheduled()!.plan) })
					}}
				</span>
			} @else if (meta()) {
				<span class="bridge-billing-summary-meta" data-bridge-billing-meta>{{ meta() }}</span>
			}
		</div>
		<div class="bridge-billing-summary-actions">
			@if (scheduled() && plan && canManage()) {
				<button type="button" class="bridge-btn-secondary" data-bridge-billing-keep [disabled]="keeping()" (click)="keep()">
					{{ keeping() ? t()('billing.current.keeping') : t()('billing.current.keep', { plan: plan.name }) }}
				</button>
			}
			<bridge-billing-portal-button />
		</div>

		@if (keepError()) {
			<bridge-alert class="bridge-billing-summary-note" variant="error">{{ keepError() }}</bridge-alert>
		}

		@if (upgrading()) {
			@if (paymentFailed()) {
				<div class="bridge-billing-summary-change" data-bridge-billing-upgrade data-state="failed" role="alert">
					<div>
						<strong>{{ t()('billing.current.paymentFailed', { plan: nameOf(upgrading()!.plan) }) }}</strong>
						<span>
							{{ canManage() ? t()('billing.current.updateCardToFinish') : t()('billing.current.askOwnerCard') }}
						</span>
					</div>
					<bridge-billing-portal-button [label]="t()('billing.updateCard')" />
				</div>
			} @else {
				<div class="bridge-billing-summary-change" data-bridge-billing-upgrade [attr.data-state]="slow() ? 'slow' : 'confirming'" role="status">
					<bridge-spinner [size]="18" />
					<div>
						<strong>{{ t()('billing.current.upgrading', { plan: nameOf(upgrading()!.plan) }) }}</strong>
						@if (slow()) {
							<span>{{ t()('billing.current.slow') }}</span>
						}
					</div>
					@if (slow()) {
						<bridge-billing-portal-button [label]="t()('billing.current.confirmPayment')" />
					}
				</div>
			}
		} @else if (arrived()) {
			<div class="bridge-billing-summary-change" data-bridge-billing-upgrade data-state="done" role="status">
				<div><strong>{{ t()('billing.onPlanNow', { plan: arrived()! }) }}</strong></div>
				<button type="button" class="bridge-checkout-notice-close" [attr.aria-label]="t()('billing.dismiss')" (click)="arrived.set(null)">×</button>
			</div>
		}
	`,
})
export class CurrentPlan {
	protected readonly t = useTranslator(() => undefined);
	protected readonly canManage = canManageBilling();
	protected readonly facts = computed(() => billing().value);

	protected readonly scheduled = computed(() => {
		const facts = this.facts();
		return facts?.waiting?.waitsFor === 'period_end' && facts.plan !== null ? facts.waiting : null;
	});
	protected readonly upgrading = computed(() => {
		const facts = this.facts();
		return facts?.waiting?.waitsFor === 'payment' && facts.plan !== null ? facts.waiting : null;
	});
	protected readonly paymentFailed = computed(() => {
		const facts = this.facts();
		return facts !== null && (facts.access === 'payment_due' || facts.status === 'past_due');
	});
	protected readonly meta = computed(() => {
		this.t(); // its words follow the screen's language
		return this.scheduled() ? '' : subscriptionMeta(this.facts());
	});
	protected readonly until = computed(() => (this.scheduled() ? formatDate(this.facts()?.waiting?.at ?? this.facts()?.periodEnd) : null));

	protected readonly keeping = signal(false);
	protected readonly keepError = signal<string | null>(null);

	// An upgrade waiting for its payment: since when, and what it was, to say "You're on Mega now" when it arrives.
	private waitingFor: string | null = null;
	private since = 0;
	protected readonly slow = signal(false);
	protected readonly arrived = signal<string | null>(null);
	private stopPolling: (() => void) | undefined;
	private slowTimer: ReturnType<typeof setTimeout> | undefined;

	constructor() {
		effect(() => {
			const target = this.upgrading()?.plan ?? null;
			const current = this.facts()?.plan?.key;
			untracked(() => {
				if (target === this.waitingFor) return;
				const was = this.waitingFor;
				this.waitingFor = target;
				if (target !== null) {
					this.arrived.set(null);
					this.watch();
					return;
				}
				this.stopWatching();
				this.slow.set(false);
				if (was !== null && current === was) this.arrived.set(this.nameOf(was));
			});
		});
		inject(DestroyRef).onDestroy(() => this.stopWatching());
	}

	protected nameOf(key: string): string {
		return plans().value?.find((p) => p.key === key)?.name ?? key;
	}

	protected async keep(): Promise<void> {
		const facts = this.facts();
		if (!facts?.plan || this.keeping()) return;
		this.keeping.set(true);
		this.keepError.set(null);
		try {
			await getBridge().billing.keepPlan(facts.plan.key);
			await billing.refresh();
		} catch (error) {
			this.keepError.set(errorMessage(error, this.t(), 'error.generic'));
		} finally {
			this.keeping.set(false);
		}
	}

	private stopWatching(): void {
		this.stopPolling?.();
		clearTimeout(this.slowTimer);
		this.stopPolling = undefined;
		this.slowTimer = undefined;
	}

	// Read the facts again from Bridge (which asks the payment provider) while a payment is awaited: a live update moves it
	// at once when there is one, and this catches the payment when live updates are off. Every 4 seconds for the first two
	// minutes, then every 30, and nothing while the tab is hidden (read once when it is shown again).
	private watch(): void {
		this.stopWatching();
		this.slow.set(false);
		this.since = Date.now();
		this.slowTimer = setTimeout(() => this.slow.set(true), SLOW_MS);
		this.stopPolling = watchPayment({
			refresh: async () => {
				await getBridge().billing.refresh();
				await billing.refresh();
			},
		});
	}
}
