import { afterNextRender, ChangeDetectionStrategy, Component, computed, DestroyRef, inject, input } from '@angular/core';
import { isForbidden, nextInvoice, useTranslator, watchUsageForNextInvoice } from '@nebulr-group/bridge-angular/internal/core';
import { nextInvoiceCopy, rowKind, type NextInvoiceRow } from './next-invoice-copy';

/**
 * What the next invoice comes to so far (TBP-1221): the plan, each add-on and the usage above what is included at the
 * prices Billing charges (a deal's own prices and discounts applied), the total and the date it is made.
 *
 * ```html
 * <bridge-next-invoice />
 * ```
 *
 * "Next invoice on Jan 8, 2027: about €12.00 so far, excl. tax". It moves with the usage: read again whenever a
 * metric's count changes (the same live updates as `CurrentUsage`) and on every billing change. An extra nothing
 * prices says why: "Not billed" for a hard limit, "No price set" for a metered one. Tax is in when Billing knows it;
 * otherwise the total is before tax. It shows nothing when nothing is billed, or for a person who may not read the
 * workspace's billing. An estimate, never the invoice.
 *
 * `<bridge-billing-routes>` shows it on the subscription page under the usage; `[nextInvoice]="false"` there leaves it off.
 */
@Component({
	selector: 'bridge-next-invoice',
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		@let words = copy();
		@if (words) {
			<section class="bridge-billing-section" [class]="klass()" [attr.style]="styleText()" data-bridge-next-invoice>
				<h2 class="bridge-billing-section-heading">{{ heading() ?? t()('billing.next.heading') }}</h2>
				<p class="bridge-billing-section-note" data-bridge-next-invoice-summary>{{ words.summary }}</p>
				<ul class="bridge-billing-usage">
					@for (row of words.rows; track row.kind + ':' + row.key) {
						<li class="bridge-billing-usage-row" [attr.data-bridge-next-invoice-line]="row.key" [attr.data-kind]="row.kind" [attr.data-priced]="row.priced">
							<div class="bridge-billing-usage-head">
								<span class="bridge-billing-usage-name">{{ row.name }} <span class="bridge-invoice-line-kind">{{ kindOf(row) }}</span></span>
								<span class="bridge-billing-usage-amount" data-bridge-next-invoice-amount>{{ row.amount }}</span>
							</div>
							@if (row.detail) {
								<span class="bridge-billing-usage-note" data-bridge-next-invoice-detail>{{ row.detail }}</span>
							}
						</li>
					}
				</ul>
				<dl class="bridge-invoice-totals" data-bridge-next-invoice-totals>
					@if (words.dealDiscount) {
						<div data-bridge-next-invoice-deal-discount><dt>{{ t()('billing.dealDiscount') }}</dt><dd>{{ words.dealDiscount }}</dd></div>
					}
					@if (words.tax) {
						<div><dt>{{ t()('billing.subtotal') }}</dt><dd>{{ words.subtotal }}</dd></div>
						<div data-bridge-next-invoice-tax><dt>{{ words.tax.label }}</dt><dd>{{ words.tax.amount }}</dd></div>
					}
					<div class="bridge-invoice-total" data-bridge-next-invoice-total>
						<dt>{{ t()('billing.next.totalSoFar') }}@if (words.taxNote) {<span class="bridge-billing-sr-only">, </span>&ngsp;<span class="bridge-invoice-line-kind">{{ words.taxNote }}</span>}</dt>
						<dd>{{ words.total }}</dd>
					</div>
				</dl>
			</section>
		}
	`,
})
export class NextInvoice {
	/** The section heading. @default 'Next invoice', in the screen's language */
	readonly heading = input<string | undefined>(undefined);
	/** Each metric's name, by its key, such as `{ qr_codes: 'QR codes' }`, over the name set in Bridge. @default the metric's name in Bridge, else the key as words */
	readonly labels = input<Readonly<Record<string, string>> | undefined>(undefined);
	/** Classes for the section (bridge-svelte's `class`). */
	readonly klass = input<string | undefined>(undefined, { alias: 'class' });
	/** Inline style for the section (bridge-svelte's `style`). */
	readonly styleText = input<string | undefined>(undefined, { alias: 'style' });

	protected readonly t = useTranslator(() => undefined);

	// A person who may not read the workspace's billing sees nothing, even after an earlier answer.
	protected readonly copy = computed(() => {
		this.t(); // its words follow the screen's language
		const loaded = nextInvoice();
		return loaded.value && !isForbidden(loaded.error) ? nextInvoiceCopy(loaded.value, this.labels()) : null;
	});

	constructor() {
		const destroyRef = inject(DestroyRef);
		afterNextRender(() => {
			const stop = watchUsageForNextInvoice();
			destroyRef.onDestroy(stop);
		});
	}

	protected kindOf(row: NextInvoiceRow): string {
		return rowKind(row);
	}
}
