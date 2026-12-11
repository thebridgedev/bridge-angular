import { ChangeDetectionStrategy, Component, computed, effect, input, signal, untracked } from '@angular/core';
import { Alert } from '@nebulr-group/bridge-angular/internal/alert';
import { canManageBilling, errorMessage, invoices, isForbidden, payerDetails, updatePayer, useTranslator, type PayerDetails } from '@nebulr-group/bridge-angular/internal/core';

type Form = { name: string; address: string; taxId: string; invoiceEmail: string };
const fromDetails = (d: PayerDetails | null): Form => ({ name: d?.name ?? '', address: d?.address ?? '', taxId: d?.taxId ?? '', invoiceEmail: d?.invoiceEmail ?? '' });

/**
 * The buyer on the workspace's invoices (TBP-1016): company name, address, VAT number and the address invoices go to.
 * A person with the `billingManage` flag edits them and saves; anyone else who may read the workspace's billing sees
 * them. Changes apply from the next invoice.
 *
 * It also says who emails the invoices: the payment provider, when one issues them, or the app itself.
 *
 * `<bridge-billing-routes>` shows it on the subscription page. It shows nothing for a person who may not read the
 * workspace's billing.
 */
@Component({
	selector: 'bridge-billing-details',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [Alert],
	template: `
		@if (!hidden()) {
			<section class="bridge-billing-section" [class]="klass()" [attr.style]="styleText()" data-bridge-billing-details [attr.data-editable]="canManage()">
				<h2 class="bridge-billing-section-heading">{{ heading() ?? t()('billing.details.heading') }}</h2>
				@if (details() === null && loaded().error) {
					<bridge-alert variant="error">{{ errorMessage(loaded().error, t(), 'error.generic') }}</bridge-alert>
				} @else if (details() === null) {
					<p class="bridge-billing-section-empty" data-bridge-billing-details-loading>{{ t()('billing.loading') }}</p>
				} @else if (canManage()) {
					<form class="bridge-billing-details-form" (submit)="save($event)" data-bridge-billing-details-form>
						<div class="bridge-billing-field">
							<label class="bridge-label" for="bridge-billing-name">{{ t()('billing.details.companyName') }}</label>
							<input id="bridge-billing-name" class="bridge-input" type="text" autocomplete="organization" maxlength="200" [value]="form().name" (input)="set('name', $event)" data-bridge-billing-details-name />
						</div>
						<div class="bridge-billing-field">
							<label class="bridge-label" for="bridge-billing-address">{{ t()('billing.details.address') }}</label>
							<textarea id="bridge-billing-address" class="bridge-input" rows="3" autocomplete="street-address" maxlength="500" [value]="form().address" (input)="set('address', $event)" data-bridge-billing-details-address></textarea>
						</div>
						<div class="bridge-billing-field">
							<label class="bridge-label" for="bridge-billing-tax-id">{{ t()('billing.vatNumber') }}</label>
							<input id="bridge-billing-tax-id" class="bridge-input" type="text" maxlength="40" [value]="form().taxId" (input)="set('taxId', $event)" data-bridge-billing-details-tax-id />
						</div>
						<div class="bridge-billing-field">
							<label class="bridge-label" for="bridge-billing-invoice-email">{{ t()('billing.details.invoiceEmail') }}</label>
							<input id="bridge-billing-invoice-email" class="bridge-input" type="email" autocomplete="email" maxlength="320" [value]="form().invoiceEmail" (input)="set('invoiceEmail', $event)" data-bridge-billing-details-invoice-email />
						</div>
						@if (failure()) {
							<bridge-alert variant="error">{{ failure() }}</bridge-alert>
						} @else if (saved() && !dirty()) {
							<bridge-alert variant="success">{{ t()('billing.details.saved') }}</bridge-alert>
						}
						<div class="bridge-billing-details-actions">
							<button type="submit" class="bridge-btn-primary" data-bridge-billing-details-save [attr.data-loading]="saving()" [disabled]="saving() || !dirty()">
								{{ saving() ? t()('billing.saving') : t()('billing.details.save') }}
							</button>
						</div>
					</form>
				} @else {
					<dl class="bridge-billing-details-list" data-bridge-billing-details-readonly>
						<div><dt class="bridge-billing-label">{{ t()('billing.details.companyName') }}</dt><dd>{{ initial().name || '—' }}</dd></div>
						<div><dt class="bridge-billing-label">{{ t()('billing.details.address') }}</dt><dd class="bridge-billing-address">{{ initial().address || '—' }}</dd></div>
						<div><dt class="bridge-billing-label">{{ t()('billing.vatNumber') }}</dt><dd>{{ initial().taxId || '—' }}</dd></div>
						<div><dt class="bridge-billing-label">{{ t()('billing.details.invoiceEmail') }}</dt><dd>{{ initial().invoiceEmail || '—' }}</dd></div>
					</dl>
				}
				@if (details() !== null) {
					<p class="bridge-billing-section-note" data-bridge-billing-details-note>{{ t()('billing.details.applyNext') }}</p>
					@if (sender() === 'provider') {
						<p class="bridge-billing-section-note" data-bridge-billing-details-sender="provider">{{ t()('billing.details.sentByProvider') }}</p>
					} @else if (sender() === 'app') {
						<p class="bridge-billing-section-note" data-bridge-billing-details-sender="app">{{ t()('billing.details.sentByApp', { app: appName() ?? t()('billing.details.theApp') }) }}</p>
					}
				}
			</section>
		}
	`,
})
export class BillingDetails {
	/** The section heading. @default 'Billing details', in the screen's language */
	readonly heading = input<string | undefined>(undefined);
	/** The app's name, in "Invoices are sent by <app> from its own system". @default 'the app', in the screen's language */
	readonly appName = input<string | undefined>(undefined);
	/** Classes for the section (bridge-svelte's `class`). */
	readonly klass = input<string | undefined>(undefined, { alias: 'class' });
	/** Inline style for the section (bridge-svelte's `style`). */
	readonly styleText = input<string | undefined>(undefined, { alias: 'style' });

	protected readonly t = useTranslator(() => undefined);
	protected readonly errorMessage = errorMessage;

	protected readonly canManage = canManageBilling();
	protected readonly loaded = payerDetails;
	protected readonly details = computed(() => payerDetails().value);
	protected readonly hidden = computed(() => this.details() === null && isForbidden(payerDetails().error));

	// Who emails invoices: the latest invoice's issuer says whether a payment provider issues them (null: the app).
	private readonly latest = computed(() => invoices().value?.[0] ?? null);
	protected readonly sender = computed(() => {
		const latest = this.latest();
		return latest === null ? null : latest.issuer !== null ? 'provider' : 'app';
	});

	// Filled at once from details already fetched, so the first render shows them.
	private readonly known = untracked(() => payerDetails().value);
	protected readonly form = signal<Form>(fromDetails(this.known));
	private loadedFrom: PayerDetails | null = this.known;
	protected readonly saving = signal(false);
	protected readonly saved = signal(false);
	protected readonly failure = signal<string | null>(null);

	protected readonly initial = computed(() => (this.details() === null ? this.form() : fromDetails(this.details())));
	protected readonly dirty = computed(() => JSON.stringify(this.form()) !== JSON.stringify(fromDetails(this.details())));

	constructor() {
		// Fill the form from the details when they arrive or change, unless the person is editing.
		effect(() => {
			const details = this.details();
			untracked(() => {
				if (details === null || details === this.loadedFrom) return;
				const editing = this.loadedFrom !== null && JSON.stringify(this.form()) !== JSON.stringify(fromDetails(this.loadedFrom));
				this.loadedFrom = details;
				if (!editing) this.form.set(fromDetails(details));
			});
		});
	}

	protected set(field: keyof Form, event: Event): void {
		const value = (event.target as HTMLInputElement | HTMLTextAreaElement).value;
		this.form.update((form) => ({ ...form, [field]: value }));
	}

	protected async save(event: Event): Promise<void> {
		event.preventDefault();
		if (this.saving() || !this.canManage()) return;
		this.saving.set(true);
		this.saved.set(false);
		this.failure.set(null);
		try {
			const form = this.form();
			const change = { name: form.name.trim(), address: form.address.trim(), taxId: form.taxId.trim(), invoiceEmail: form.invoiceEmail.trim() };
			const next = await updatePayer(change);
			this.loadedFrom = next;
			this.form.set(fromDetails(next));
			this.saved.set(true);
			await payerDetails.refresh();
		} catch (error) {
			this.failure.set(error instanceof Error && !('kind' in error) && error.message ? error.message : errorMessage(error, this.t(), 'error.generic'));
		} finally {
			this.saving.set(false);
		}
	}
}
