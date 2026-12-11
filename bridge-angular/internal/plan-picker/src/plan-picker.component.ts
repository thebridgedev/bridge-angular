import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, input, signal, type TemplateRef } from '@angular/core';
import type { Plan, PlanChange, Price } from '@nebulr-group/bridge-auth-core';
import {
	billing,
	canManageBilling,
	errorMessage,
	flagsStatus,
	formatAmount,
	formatDate,
	formatPrice,
	getBridge,
	intervalSuffix,
	isFreePick,
	keep,
	minAmount,
	pickKind,
	pickLabel,
	planFeatures,
	plans,
	textParts,
	trialDays,
	useTranslator,
	type BridgeMessageKey,
	type TextPart,
} from '@nebulr-group/bridge-angular/internal/core';
import { Alert } from '@nebulr-group/bridge-angular/internal/alert';
import { Spinner } from '@nebulr-group/bridge-angular/internal/spinner';
import { BillingPortalButton } from '@nebulr-group/bridge-angular/internal/billing-portal-button';

/** What a `planCard` template gets (`let-card`). `prices` is the plan's full price list; `interval` is the selected one. */
export interface PlanCardContext {
	readonly $implicit: { plan: Plan; prices: readonly Price[]; isCurrent: boolean; interval: string; canChoose: boolean; onPick: (price?: Price) => void };
}

/** What a `planDescription` or `planFooter` template gets (`let-card`). */
export interface PlanPartContext {
	readonly $implicit: { plan: Plan; isCurrent: boolean };
}

const INTERVAL_ORDER = ['day', 'week', 'month', 'year'];
const INTERVAL_LABELS: Record<string, BridgeMessageKey> = {
	day: 'billing.interval.day',
	week: 'billing.interval.week',
	month: 'billing.interval.month',
	year: 'billing.interval.year',
};
const NOT_AVAILABLE: Record<string, BridgeMessageKey> = {
	day: 'billing.plans.notAvailable.day',
	week: 'billing.plans.notAvailable.week',
	month: 'billing.plans.notAvailable.month',
	year: 'billing.plans.notAvailable.year',
};

/**
 * The plans on offer, as cards, with an interval switch (Monthly / Yearly) when the plans have more than one. Choosing
 * a plan changes it, or sends the person to checkout when it needs a payment method; switching from a paid plan asks
 * to confirm first.
 *
 * Only a person with the `billingManage` flag may choose. Anyone else sees the plans with the buttons off and a note to
 * ask the workspace owner.
 *
 * `planCard` replaces a whole card; `planDescription` and `planFooter` replace parts of the default one.
 *
 * The element is bridge-svelte's `<div data-bridge-plan-selector>`; a `class` or `style` on it stays.
 */
@Component({
	selector: 'bridge-plan-picker',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [NgTemplateOutlet, Alert, Spinner, BillingPortalButton],
	host: {
		'data-bridge-plan-selector': '',
		'[attr.data-loading]': 'loading() || picking()',
		'[attr.data-state]': 'uiState()',
		'[attr.data-can-manage]': 'canManage()',
	},
	templateUrl: './plan-picker.component.html',
})
export class PlanPicker {
	/** A heading above the plans, beside the interval switch. */
	readonly heading = input<string | undefined>(undefined);
	/** The interval selected at first, when the plans offer it. @default 'year' */
	readonly defaultInterval = input('year');
	/** Called after the plan changed here (not when the person is sent to checkout). */
	readonly onChanged = input<((detail: { plan: Plan; change: PlanChange }) => void) | undefined>(undefined);
	/** Replaces a whole card. */
	readonly planCard = input<TemplateRef<PlanCardContext> | null | undefined>();
	/** Replaces the default card's description. */
	readonly planDescription = input<TemplateRef<PlanPartContext> | null | undefined>();
	/** Rendered at the bottom of the default card. */
	readonly planFooter = input<TemplateRef<PlanPartContext> | null | undefined>();
	readonly emptyState = input<TemplateRef<unknown> | null | undefined>();
	readonly loadingState = input<TemplateRef<unknown> | null | undefined>();

	protected readonly t = useTranslator(() => undefined);
	protected readonly canManage = canManageBilling();
	protected readonly formatAmount = formatAmount;
	protected readonly intervalSuffix = intervalSuffix;
	protected readonly pickKind = pickKind;
	protected readonly planFeatures = planFeatures;
	protected readonly trialDays = trialDays;

	protected readonly picking = signal(false);
	protected readonly pickError = signal<string | null>(null);
	protected readonly successNotice = signal<string | null>(null);
	private successTimer: ReturnType<typeof setTimeout> | undefined;
	protected readonly confirmTarget = signal<{ plan: Plan; price: Price | undefined } | null>(null);
	protected readonly confirmBusy = signal(false);
	protected readonly confirmError = signal<string | null>(null);
	protected readonly retrying = signal(false);
	protected readonly intervalOverride = signal<string | null>(null);

	protected readonly facts = computed(() => billing().value);
	protected readonly currentKey = computed(() => this.facts()?.plan?.key ?? null);
	protected readonly loading = computed(() => plans().value === null && plans().error === null);
	protected readonly loadError = computed(() => (plans().value === null && plans().error !== null ? errorMessage(plans().error, this.t(), 'error.generic') : null));
	// The person who created this workspace had used the app's free plans or trials per person: no free plan and no trial.
	protected readonly freeUsed = computed(() => this.facts()?.freeUsed === true);
	protected readonly list = computed(() => {
		const currentKey = this.currentKey();
		const freeUsed = this.freeUsed();
		return (plans().value ?? []).filter((p) => (!p.archived || p.key === currentKey) && (!freeUsed || p.key === currentKey || minAmount(p) > 0));
	});
	protected readonly flagsKnown = computed(() => flagsStatus() === 'ready' || flagsStatus() === 'error');
	// A change on its way, shown on the plan it is for, so it never rests on a message that goes away.
	protected readonly waiting = computed(() => this.facts()?.waiting ?? null);
	protected readonly startsAt = computed(() => {
		const waiting = this.waiting();
		return waiting?.waitsFor === 'period_end' ? formatDate(waiting.at ?? this.facts()?.periodEnd) : null;
	});

	protected readonly uiState = computed(() => {
		const facts = this.facts();
		if (!facts) return 'idle';
		if (facts.access === 'payment_due' || facts.status === 'past_due') return 'payment-failed';
		if (facts.plan === null || facts.access === 'needs_plan') return 'select-plan';
		if (facts.status === 'trialing') return 'trial';
		return 'active';
	});

	// Intervals any paid price is offered in, in a stable order.
	protected readonly availableIntervals = computed(() => {
		const found = this.list().flatMap((plan) => plan.prices.filter((p) => p.amount > 0 && p.interval).map((p) => p.interval as string));
		const others = found.filter((i, at) => !INTERVAL_ORDER.includes(i) && found.indexOf(i) === at);
		return [...INTERVAL_ORDER.filter((i) => found.includes(i)), ...others];
	});
	protected readonly showIntervalTabs = computed(() => this.availableIntervals().length >= 2);
	protected readonly selectedInterval = computed(() => {
		const available = this.availableIntervals();
		const override = this.intervalOverride();
		if (override && available.includes(override)) return override;
		return available.includes(this.defaultInterval()) ? this.defaultInterval() : (available[0] ?? this.defaultInterval());
	});

	// Cheapest first, by each plan's cheapest price in any interval, so cards stay put on a tab switch.
	protected readonly sortedPlans = computed(() => [...this.list()].sort((a, b) => minAmount(a) - minAmount(b)));
	protected readonly currentPlan = computed(() => this.list().find((p) => p.key === this.currentKey()) ?? null);
	protected readonly currentPlanName = computed(() => this.currentPlan()?.name ?? this.facts()?.plan?.name ?? this.t()('billing.plans.yourCurrentPlan'));

	/** "Switch from <current> to <new> (price).", with the two plan names in bold wherever the language puts them. */
	protected readonly confirmParts = computed(() => {
		const target = this.confirmTarget();
		return target ? textParts(this.t()('billing.plans.confirmBody', { ...keep(['current', 'plan']), price: formatPrice(target.price) }), ['current', 'plan']) : [];
	});

	constructor() {
		inject(DestroyRef).onDestroy(() => clearTimeout(this.successTimer));
	}

	protected isText(part: TextPart): part is { readonly text: string } {
		return 'text' in part;
	}

	protected pickLabel(kind: Parameters<typeof pickLabel>[0], plan: Plan): string {
		this.t(); // its words follow the screen's language
		return pickLabel(kind, plan);
	}

	protected intervalLabel(interval: string): string {
		const key = INTERVAL_LABELS[interval];
		return key === undefined ? interval.charAt(0).toUpperCase() + interval.slice(1) : this.t()(key);
	}

	/** "Not available monthly": a plan without a price in the selected interval. */
	protected notAvailable(interval: string): string {
		const key = NOT_AVAILABLE[interval];
		return key === undefined ? this.t()('billing.plans.notAvailable', { interval: this.intervalLabel(interval).toLowerCase() }) : this.t()(key);
	}

	// The prices a card shows under the selected interval: one button each. A
	// free or interval-less price shows under every tab.
	protected pricesForInterval(plan: Plan): Price[] {
		const exact = plan.prices.filter((p) => p.interval === this.selectedInterval());
		if (exact.length > 0) return exact;
		const unbound = plan.prices.filter((p) => !p.interval);
		if (unbound.length > 0) return unbound;
		const free = plan.prices.find((p) => p.amount === 0);
		return free ? [free] : [];
	}

	protected pickFor(plan: Plan): (price?: Price) => void {
		return (price?: Price) => void this.handlePick(plan, price);
	}

	private changeNotice(plan: Plan, price: Price | undefined): string {
		return this.t()('billing.plans.changed', { plan: plan.name, price: formatPrice(price) });
	}

	private showSuccess(message: string): void {
		this.successNotice.set(message);
		clearTimeout(this.successTimer);
		this.successTimer = setTimeout(() => this.successNotice.set(null), 6000);
	}

	/** Chooses the plan. True when the person is on their way to checkout. */
	private async choose(plan: Plan, price: Price | undefined): Promise<boolean> {
		const change = await getBridge().billing.choosePlan({
			plan: plan.key,
			...(price ? { currency: price.currency } : {}),
			...(price?.interval ? { interval: price.interval } : {}),
		});
		if (change.status === 'payment_required') {
			window.location.assign(change.checkout.url);
			return true;
		}
		await billing.refresh();
		// A change that waits (for the end of the period, or for its payment) is shown where it belongs, in the current-plan
		// box and on the plan's card, and stays there; only a change that is done gets a message that goes away.
		if (change.status === 'changed') this.showSuccess(this.changeNotice(plan, price));
		this.onChanged()?.({ plan, change });
		return false;
	}

	// Switching away from a paid plan happens without checkout, so it is confirmed first.
	private needsConfirm(plan: Plan, price: Price | undefined): boolean {
		const currentPlan = this.currentPlan();
		return !isFreePick(plan, price) && currentPlan !== null && currentPlan.key !== plan.key && minAmount(currentPlan) > 0;
	}

	protected async handlePick(plan: Plan, price?: Price): Promise<void> {
		if (!this.canManage() || this.picking()) return;
		this.pickError.set(null);
		if (this.needsConfirm(plan, price)) {
			this.confirmTarget.set({ plan, price });
			this.confirmError.set(null);
			return;
		}
		this.picking.set(true);
		let leaving = false;
		try {
			leaving = await this.choose(plan, price);
		} catch (error) {
			this.pickError.set(errorMessage(error, this.t(), 'error.generic'));
		} finally {
			if (!leaving) this.picking.set(false);
		}
	}

	protected async confirmPlanChange(): Promise<void> {
		const target = this.confirmTarget();
		if (!target) return;
		const { plan, price } = target;
		this.confirmBusy.set(true);
		this.confirmError.set(null);
		let leaving = false;
		try {
			leaving = await this.choose(plan, price);
			this.confirmTarget.set(null);
		} catch (error) {
			this.confirmError.set(errorMessage(error, this.t(), 'error.generic'));
		} finally {
			if (!leaving) this.confirmBusy.set(false);
		}
	}

	protected async retryPlans(): Promise<void> {
		this.retrying.set(true);
		try {
			await plans.refresh();
		} finally {
			this.retrying.set(false);
		}
	}
}
