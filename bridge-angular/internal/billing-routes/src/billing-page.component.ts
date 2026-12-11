import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { readReturnTo, STANDARD_FLAGS } from '@nebulr-group/bridge-auth-core';
import { billingInvoiceId, flag, parseBillingPage, peekConfig, ROUTE_PARAM, translator, type BillingPage, type BridgeMessageKey } from '@nebulr-group/bridge-angular/internal/core';
import { AddCardButton } from '@nebulr-group/bridge-angular/internal/add-card-button';
import { Addons } from '@nebulr-group/bridge-angular/internal/addons';
import { BillingDetails } from '@nebulr-group/bridge-angular/internal/billing-details';
import { CheckoutNotice } from '@nebulr-group/bridge-angular/internal/checkout-notice';
import { CurrentPlan } from '@nebulr-group/bridge-angular/internal/current-plan';
import { CurrentUsage } from '@nebulr-group/bridge-angular/internal/current-usage';
import { InvoicePrint } from '@nebulr-group/bridge-angular/internal/invoice-print';
import { Invoices } from '@nebulr-group/bridge-angular/internal/invoices';
import { NextInvoice } from '@nebulr-group/bridge-angular/internal/next-invoice';
import { PlanPicker } from '@nebulr-group/bridge-angular/internal/plan-picker';
import { Spinner } from '@nebulr-group/bridge-angular/internal/spinner';

/** The options `BridgeBillingRoutes` reads from its route's `data`: bridge-svelte's `<BridgeBillingRoutes>` props. */
export interface BridgeBillingRoutesData {
	/** Where the "Back" link goes, or `false` for no link. @default `billing.back`, else '/' */
	readonly back?: string | false;
	/** Confirm and announce a return from checkout. `false` leaves it to your own CheckoutNotice. @default true */
	readonly checkoutNotice?: boolean;
	/** Show the invoices on the subscription page. @default true */
	readonly invoices?: boolean;
	/** Show the billing details (the buyer on invoices) on the subscription page. @default true */
	readonly billingDetails?: boolean;
	/** Show "Add a card" while the workspace waits for a card. @default true */
	readonly addCard?: boolean;
	/** The app's name, where the billing details say who sends invoices. @default 'the app' */
	readonly appName?: string;
	/** Show the add-ons the app sells, with Add and Remove, on the subscription page. @default true */
	readonly addons?: boolean;
	/** Show this period's usage of each metric the plan counts, with its cost. @default true */
	readonly usage?: boolean;
	/** The metrics' names on the usage card, by key, such as `{ qr_codes: 'QR codes' }`. */
	readonly usageLabels?: Readonly<Record<string, string>>;
	/** Show what the next invoice comes to so far, under the usage. @default true */
	readonly nextInvoice?: boolean;
}

const DEFAULT_HEADINGS: Record<BillingPage, BridgeMessageKey> = {
	manage: 'billing.routes.subscription',
	plan: 'billing.routes.choosePlan',
	success: 'billing.routes.subscription',
	error: 'billing.paymentNotConfirmed',
	invoice: 'billing.routes.invoice',
};

/**
 * The page `BridgeBillingRoutes` serves: bridge-svelte's `<BridgeBillingRoutes>`. Under `billing.base`: the subscription
 * page (the current plan, "Manage billing", "Add a card" while the workspace waits for one, this period's usage, the
 * add-ons, the plans to change to, the billing details and the invoices), `invoices/<id>` (one invoice's billing details,
 * printable), `plan` (the paywall: once a plan is active it goes on to the page the person was headed for), `success`
 * (where checkouts of earlier versions returned: on to the subscription page) and `error` (a failed checkout).
 */
@Component({
	selector: 'bridge-billing-page',
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: { style: 'display: contents' },
	imports: [AddCardButton, Addons, BillingDetails, CheckoutNotice, CurrentPlan, CurrentUsage, InvoicePrint, Invoices, NextInvoice, PlanPicker, Spinner],
	template: `
		@if (current(); as p) {
			<div [attr.data-bridge-billing-route]="p" style="display: contents">
				<div class="bridge-billing-page">
					@if (option('checkoutNotice') !== false && p !== 'error' && p !== 'invoice') {
						<bridge-checkout-notice [onConfirmed]="p === 'plan' ? choose : undefined" />
					}
					@if (backHref() !== null) {
						<a class="bridge-billing-back" [attr.href]="backHref()" data-bridge-billing-back>
							<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
								<path d="M10 3.5 5.5 8l4.5 4.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
							</svg>
							{{ t('billing.routes.back') }}
						</a>
					}
					<h1 class="bridge-billing-heading">{{ t(headings[p]) }}</h1>
					@if (p === 'manage') {
						<p class="bridge-billing-text">{{ t('billing.routes.manageIntro') }}</p>
						<bridge-current-plan />
						@if (option('addCard') !== false) {
							<bridge-add-card-button class="bridge-billing-action" />
						}
						@if (option('usage') !== false) {
							<bridge-current-usage [labels]="data().usageLabels" />
						}
						@if (option('nextInvoice') !== false) {
							<bridge-next-invoice [labels]="data().usageLabels" />
						}
						@if (option('addons') !== false) {
							<bridge-addons />
						}
						<bridge-plan-picker [heading]="t('billing.routes.changePlan')" />
						@if (option('billingDetails') !== false) {
							<bridge-billing-details [appName]="data().appName" />
						}
						@if (option('invoices') !== false) {
							<bridge-invoices />
						}
					} @else if (p === 'invoice' && invoiceId()) {
						<bridge-invoice-print [id]="invoiceId()!" />
					} @else if (p === 'plan') {
						<p class="bridge-billing-text">{{ t('billing.routes.planIntro') }}</p>
						<bridge-plan-picker [onChanged]="choose" />
					} @else if (p === 'success') {
						<bridge-spinner />
					} @else if (p === 'error') {
						<p class="bridge-billing-text">
							{{ t('billing.routes.errorText') }}
						</p>
						<a class="bridge-btn-primary bridge-billing-action" [attr.href]="manageHref">{{ t('billing.routes.backToSubscription') }}</a>
					}
				</div>
			</div>
		}
	`,
})
export class BridgeBillingPage {
	private readonly route = inject(ActivatedRoute);
	private readonly router = inject(Router);
	private readonly params = toSignal(this.route.paramMap);
	private readonly routeData = toSignal(this.route.data);

	protected readonly data = computed(() => (this.routeData() ?? {}) as BridgeBillingRoutesData);
	protected readonly t = translator();
	protected readonly headings = DEFAULT_HEADINGS;
	private readonly config = peekConfig();
	private readonly base = this.config?.billingBase ?? '/subscription';
	protected readonly manageHref = this.base || '/';
	private readonly appActive = flag(this.config?.flagKeys.appActive ?? STANDARD_FLAGS.appActive);
	private readonly rest = computed(() => this.params()?.get(ROUTE_PARAM) ?? '');
	protected readonly current = computed(() => parseBillingPage(this.rest()));
	protected readonly invoiceId = computed(() => billingInvoiceId(this.rest()));

	protected option(key: 'checkoutNotice' | 'invoices' | 'billingDetails' | 'addCard' | 'addons' | 'usage' | 'nextInvoice'): boolean | undefined {
		return this.data()[key];
	}

	// The "Back" link: the page the person was headed for when it is in the address, else the app's home.
	protected readonly backHref = computed(() => {
		this.params();
		const back = this.data().back;
		if (this.current() === 'invoice') return this.manageHref;
		if (back === false || (back === undefined && this.config?.billingBack === null)) return null;
		return back ?? readReturnTo(location.href, this.config?.returnToParam) ?? this.config?.billingBack ?? '/';
	});

	// On the plan page: once a plan was chosen here and the app is active, go on.
	private readonly chosen = signal(false);
	private leaving = false;
	protected readonly choose = (): void => this.chosen.set(true);

	constructor() {
		// An old checkout's return address, `/subscription/success`: on to the subscription page, with the checkout's details
		// kept so the payment is confirmed there.
		effect(() => {
			if (this.current() !== 'success') return;
			void this.router.navigateByUrl(`${this.manageHref}${location.search}`, { replaceUrl: true });
		});
		effect(() => {
			if (this.current() !== 'plan' || !this.chosen() || !this.appActive() || this.leaving) return;
			this.leaving = true;
			void this.router.navigateByUrl(readReturnTo(location.href, this.config?.returnToParam) ?? this.config?.afterSignIn ?? '/');
		});
	}
}
