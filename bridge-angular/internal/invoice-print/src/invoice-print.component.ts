import { ChangeDetectionStrategy, Component, computed, effect, input, signal, untracked } from '@angular/core';
import { Alert } from '@nebulr-group/bridge-angular/internal/alert';
import { Spinner } from '@nebulr-group/bridge-angular/internal/spinner';
import {
	errorMessage,
	formatAmount,
	formatDate,
	getBridge,
	getInvoice,
	invoices,
	invoiceStatusLabel,
	useTranslator,
	type BridgeMessageKey,
	type InvoiceBasis,
	type InvoiceLine,
} from '@nebulr-group/bridge-angular/internal/core';

const lineKind: Record<InvoiceLine['kind'], BridgeMessageKey> = { plan: 'billing.line.plan', addon: 'billing.line.addon', usage: 'billing.line.usage', proration: 'billing.line.proration' };

/**
 * One period's billing details, printable (TBP-1016): the lines with their discounts, the deal's discount, tax and
 * totals, and the buyer. It is not an invoice, and says so: the invoice comes from the issuing system. Print prints
 * this page only.
 *
 * `<bridge-billing-routes>` serves it at `<billing base>/invoices/<id>`; elsewhere, pass the basis's `id`.
 */
@Component({
	selector: 'bridge-invoice-print',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [Alert, Spinner],
	template: `
		@let shown = invoice();
		<article class="bridge-billing-section bridge-invoice" [class]="klass()" [attr.style]="styleText()" [attr.data-bridge-invoice]="id()">
			@if (shown) {
				<header class="bridge-invoice-header">
					<div>
						<h2 class="bridge-billing-section-heading">{{ t()('billing.invoice.heading', { period: period(shown) }) }}</h2>
						<p class="bridge-invoice-not" data-bridge-invoice-not-an-invoice>{{ t()('billing.invoice.notAnInvoice') }}</p>
					</div>
					<button type="button" class="bridge-btn-secondary" data-bridge-invoice-print (click)="print()">{{ t()('billing.invoice.print') }}</button>
				</header>

				<dl class="bridge-billing-details-list bridge-invoice-facts">
					<div><dt class="bridge-billing-label">{{ t()('billing.invoice.number') }}</dt><dd>{{ shown.issued?.number ?? '—' }}</dd></div>
					<div><dt class="bridge-billing-label">{{ t()('billing.status') }}</dt><dd [attr.data-bridge-invoice-status]="shown.status">{{ statusLabel(shown) }}</dd></div>
					@if (shown.issued?.issuedAt) {
						<div><dt class="bridge-billing-label">{{ t()('billing.invoice.issued') }}</dt><dd>{{ formatDate(shown.issued!.issuedAt) }}</dd></div>
					}
					@if (shown.issued?.dueAt) {
						<div><dt class="bridge-billing-label">{{ t()('billing.invoice.due') }}</dt><dd>{{ formatDate(shown.issued!.dueAt) }}</dd></div>
					}
					@if (shown.paidAt) {
						<div><dt class="bridge-billing-label">{{ t()('billing.invoice.paid') }}</dt><dd>{{ formatDate(shown.paidAt) }}</dd></div>
					}
				</dl>

				@if (shown.buyer) {
					<div class="bridge-invoice-buyer" data-bridge-invoice-buyer>
						<span class="bridge-billing-label">{{ t()('billing.invoice.billedTo') }}</span>
						@if (shown.buyer.name) {<strong>{{ shown.buyer.name }}</strong>}
						@if (shown.buyer.address) {<span class="bridge-billing-address">{{ shown.buyer.address }}</span>}
						@if (shown.buyer.country) {<span>{{ shown.buyer.country }}</span>}
						@if (shown.buyer.taxId) {<span>{{ t()('billing.invoice.vatNumber', { taxId: shown.buyer.taxId }) }}</span>}
						@if (shown.buyer.invoiceEmail) {<span>{{ shown.buyer.invoiceEmail }}</span>}
					</div>
				}

				<div class="bridge-billing-table-wrapper">
					<table class="bridge-billing-table" data-bridge-invoice-lines>
						<thead>
							<tr>
								<th scope="col">{{ t()('billing.invoice.item') }}</th>
								<th scope="col" class="bridge-billing-amount">{{ t()('billing.invoice.quantity') }}</th>
								<th scope="col" class="bridge-billing-amount">{{ t()('billing.invoice.listPrice') }}</th>
								<th scope="col" class="bridge-billing-amount">{{ t()('billing.invoice.discount') }}</th>
								<th scope="col" class="bridge-billing-amount">{{ t()('billing.amount') }}</th>
							</tr>
						</thead>
						<tbody>
							@for (line of shown.lines; track $index) {
								<tr [attr.data-bridge-invoice-line]="line.kind">
									<td><span class="bridge-invoice-line-name">{{ line.name }}</span>&ngsp;<span class="bridge-invoice-line-kind">{{ kindOf(line) }}</span></td>
									<td class="bridge-billing-amount">{{ line.quantity }}</td>
									<td class="bridge-billing-amount">{{ money(line.listAmount, shown) }}</td>
									<td class="bridge-billing-amount">{{ line.listAmount * line.quantity > line.amount ? '−' + money(line.listAmount * line.quantity - line.amount, shown) : '—' }}</td>
									<td class="bridge-billing-amount">{{ money(line.amount, shown) }}</td>
								</tr>
							}
						</tbody>
					</table>
				</div>

				<dl class="bridge-invoice-totals" data-bridge-invoice-totals>
					@if (shown.dealDiscount) {
						<div data-bridge-invoice-deal-discount><dt>{{ t()('billing.dealDiscount') }}</dt><dd>−{{ money(shown.dealDiscount, shown) }}</dd></div>
					}
					<div><dt>{{ t()('billing.subtotal') }}</dt><dd>{{ money(shown.subtotal, shown) }}</dd></div>
					@if (shown.tax && shown.tax.basisPoints !== null) {
						<div data-bridge-invoice-tax><dt>{{ t()('billing.invoice.tax', { rate: percent(shown.tax.basisPoints) }) }}</dt><dd>{{ money(shown.tax.amount, shown) }}</dd></div>
					}
					<div class="bridge-invoice-total" data-bridge-invoice-total><dt>{{ t()('billing.invoice.total') }}</dt><dd>{{ money(shown.total, shown) }}</dd></div>
				</dl>
			} @else if (failure()) {
				<bridge-alert variant="error">{{ failure() }}</bridge-alert>
			} @else {
				<bridge-spinner />
			}
		</article>
	`,
})
export class InvoicePrint {
	/** The invoice basis to show. */
	readonly id = input.required<string>();
	/** Classes for the article (bridge-svelte's `class`). */
	readonly klass = input<string | undefined>(undefined, { alias: 'class' });
	/** Inline style for the article (bridge-svelte's `style`). */
	readonly styleText = input<string | undefined>(undefined, { alias: 'style' });

	protected readonly t = useTranslator(() => undefined);
	protected readonly formatDate = formatDate;

	// Already in the list when the person came from it; otherwise fetched on its own.
	private readonly fetched = signal<InvoiceBasis | null>(null);
	protected readonly failure = signal<string | null>(null);
	protected readonly invoice = computed(() => {
		const fetched = this.fetched();
		return fetched?.id === this.id() ? fetched : this.listed(this.id());
	});

	constructor() {
		effect((onCleanup) => {
			const wanted = this.id();
			if (untracked(() => this.listed(wanted)) !== null) return;
			let alive = true;
			untracked(() => this.failure.set(null));
			getInvoice(wanted, getBridge()).then(
				(found) => {
					if (alive) this.fetched.set(found);
				},
				(error: unknown) => {
					if (alive) this.failure.set((error as { status?: number } | null)?.status === 404 ? this.t()('billing.invoice.notFound') : errorMessage(error, this.t(), 'error.generic'));
				},
			);
			onCleanup(() => {
				alive = false;
			});
		});
	}

	private listed(wanted: string): InvoiceBasis | null {
		return invoices().value?.find((each) => each.id === wanted) ?? null;
	}

	protected money(amount: number | null | undefined, basis: InvoiceBasis): string {
		return formatAmount(amount ?? 0, basis.currency);
	}

	protected percent(basisPoints: number): string {
		return `${(basisPoints / 100).toLocaleString(undefined, { maximumFractionDigits: 2 })}%`;
	}

	protected kindOf(line: InvoiceLine): string {
		return lineKind[line.kind] === undefined ? line.kind : this.t()(lineKind[line.kind]);
	}

	protected statusLabel(invoice: InvoiceBasis): string {
		this.t(); // its words follow the screen's language
		return invoiceStatusLabel(invoice.status);
	}

	protected print(): void {
		window.print();
	}

	protected period(basis: InvoiceBasis): string {
		const start = formatDate(basis.period.start);
		const end = formatDate(basis.period.end);
		return start && end ? `${start} – ${end}` : (start ?? end ?? '—');
	}
}
