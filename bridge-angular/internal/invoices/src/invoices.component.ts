import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { Alert } from '@nebulr-group/bridge-angular/internal/alert';
import { errorMessage, formatAmount, formatDate, invoices, invoiceStatusLabel, isForbidden, peekConfig, useTranslator, type InvoiceBasis } from '@nebulr-group/bridge-angular/internal/core';

/**
 * The workspace's invoices (TBP-1016): number, period, amount and status, newest first. A row opens the invoice the
 * issuing system made (its own page, in a new tab) when there is one, and otherwise the printable billing details of
 * that period, at `<billing base>/invoices/<id>`.
 *
 * `<bridge-billing-routes>` shows it on the subscription page. It shows nothing for a person who may not read the
 * workspace's billing.
 */
@Component({
	selector: 'bridge-invoices',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [Alert],
	template: `
		@let shown = loaded();
		@if (!hidden()) {
			<section class="bridge-billing-section" [class]="klass()" [attr.style]="styleText()" data-bridge-invoices>
				<h2 class="bridge-billing-section-heading">{{ heading() ?? t()('billing.invoices.heading') }}</h2>
				@if (shown.value === null && shown.error) {
					<bridge-alert variant="error">{{ errorMessage(shown.error, t(), 'error.generic') }}</bridge-alert>
				} @else if (shown.value === null) {
					<p class="bridge-billing-section-empty" data-bridge-invoices-loading>{{ t()('billing.loading') }}</p>
				} @else if (list().length === 0) {
					<p class="bridge-billing-section-empty" data-bridge-invoices-empty>{{ t()('billing.invoices.empty') }}</p>
				} @else {
					<div class="bridge-billing-table-wrapper">
						<table class="bridge-billing-table">
							<thead>
								<tr>
									<th scope="col">{{ t()('billing.invoices.number') }}</th>
									<th scope="col">{{ t()('billing.invoices.period') }}</th>
									<th scope="col" class="bridge-billing-amount">{{ t()('billing.amount') }}</th>
									<th scope="col">{{ t()('billing.status') }}</th>
									<th scope="col"><span class="bridge-billing-sr-only">{{ t()('billing.invoices.open') }}</span></th>
								</tr>
							</thead>
							<tbody>
								@for (invoice of list(); track invoice.id) {
									<tr [attr.data-bridge-invoice-row]="invoice.id" [attr.data-status]="invoice.status">
										<td data-bridge-invoice-number>{{ invoice.issued?.number ?? '—' }}</td>
										<td>{{ period(invoice) }}</td>
										<td class="bridge-billing-amount">{{ formatAmount(invoice.total, invoice.currency) }}</td>
										<td><span class="bridge-billing-invoice-status" [attr.data-status]="invoice.status">{{ statusLabel(invoice) }}</span></td>
										<td class="bridge-billing-row-action">
											@if (invoice.issued?.url) {
												<a [attr.href]="invoice.issued!.url" target="_blank" rel="noopener noreferrer" data-bridge-invoice-open="issued">{{ t()('billing.invoices.viewInvoice') }}</a>
											} @else {
												<a [attr.href]="printable(invoice)" data-bridge-invoice-open="details">{{ t()('billing.invoices.viewDetails') }}</a>
											}
										</td>
									</tr>
								}
							</tbody>
						</table>
					</div>
				}
			</section>
		}
	`,
})
export class Invoices {
	/** The section heading. @default 'Invoices', in the screen's language */
	readonly heading = input<string | undefined>(undefined);
	/** Classes for the section (bridge-svelte's `class`). */
	readonly klass = input<string | undefined>(undefined, { alias: 'class' });
	/** Inline style for the section (bridge-svelte's `style`). */
	readonly styleText = input<string | undefined>(undefined, { alias: 'style' });

	protected readonly t = useTranslator(() => undefined);
	protected readonly errorMessage = errorMessage;
	protected readonly formatAmount = formatAmount;

	private readonly base = peekConfig()?.billingBase ?? '/subscription';
	protected readonly loaded = invoices;
	protected readonly list = computed(() => invoices().value ?? []);
	protected readonly hidden = computed(() => invoices().value === null && isForbidden(invoices().error));

	protected period(invoice: InvoiceBasis): string {
		const start = formatDate(invoice.period.start);
		const end = formatDate(invoice.period.end);
		if (start && end) return `${start} – ${end}`;
		return start ?? end ?? '—';
	}

	protected statusLabel(invoice: InvoiceBasis): string {
		this.t(); // its words follow the screen's language
		return invoiceStatusLabel(invoice.status);
	}

	protected printable(invoice: InvoiceBasis): string {
		return `${this.base}/invoices/${encodeURIComponent(invoice.id)}`;
	}
}
