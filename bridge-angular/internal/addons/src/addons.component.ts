import { ChangeDetectionStrategy, Component, computed, DestroyRef, effect, inject, input, signal } from '@angular/core';
import {
	addAddon,
	addonPrice,
	addons,
	billing,
	canManageBilling,
	errorMessage,
	formatDate,
	formatPrice,
	getBridge,
	heldAddon,
	plans,
	removeAddon,
	useTranslator,
	watchPayment,
	type Addon,
} from '@nebulr-group/bridge-angular/internal/core';
import { Alert } from '@nebulr-group/bridge-angular/internal/alert';
import { Spinner } from '@nebulr-group/bridge-angular/internal/spinner';

/**
 * The add-ons the app sells next to its plans (TBP-819): each with its price and Add or Remove. Add goes through the
 * payment provider as a plan change does: a checkout, or the running subscription changed and paid now (the row waits
 * for the payment). Remove takes effect at the end of the period, and the row says when it ends.
 *
 * `<bridge-billing-routes>` shows it on the subscription page under the current plan; `[addons]="false"` there leaves it
 * off. It shows nothing when the app sells no add-ons. The buttons are for people with the `billingManage` flag.
 */
@Component({
	selector: 'bridge-addons',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [Alert, Spinner],
	template: `
		@let loaded = addons();
		@if (list().length > 0 || (loaded.value === null && loaded.error)) {
			<section class="bridge-billing-section" [class]="klass()" [attr.style]="styleText()" data-bridge-addons>
				<h2 class="bridge-billing-section-heading">{{ heading() ?? t()('billing.addons.heading') }}</h2>
				@if (loaded.value === null && loaded.error) {
					<bridge-alert variant="error">{{ errorMessage(loaded.error, t(), 'error.generic') }}</bridge-alert>
				} @else {
					<p class="bridge-billing-section-note">{{ t()('billing.addons.note') }}</p>
					@if (failure()) {
						<bridge-alert variant="error">{{ failure() }}</bridge-alert>
					}
					<ul class="bridge-billing-addons">
						@for (addon of list(); track addon.key) {
							@let held = heldAddon(facts(), addon.key);
							@let price = addonPrice(addon, currentPlan());
							<li
								class="bridge-billing-addon"
								[attr.data-bridge-addon-row]="addon.key"
								[attr.data-state]="confirming() === addon.key ? 'confirming' : held?.endsAtPeriodEnd ? 'ending' : held ? 'added' : 'offered'"
							>
								<div class="bridge-billing-addon-text">
									<div class="bridge-billing-addon-name">{{ addon.name }}</div>
									@if (addon.description) {
										<div class="bridge-billing-addon-description">{{ addon.description }}</div>
									}
								</div>
								<div class="bridge-billing-addon-end">
									<span class="bridge-billing-addon-price" data-bridge-addon-price>{{ price ? '+ ' + formatPrice(price) : '—' }}</span>
									@if (confirming() === addon.key) {
										<span class="bridge-billing-addon-state" role="status" data-bridge-addon-confirming>
											<bridge-spinner [size]="14" /> {{ t()('billing.confirmingPayment') }}
										</span>
									} @else if (held?.endsAtPeriodEnd) {
										<span class="bridge-billing-addon-state" data-bridge-addon-ends>
											{{ periodEnd() ? t()('billing.ends', { date: periodEnd() ?? '' }) : t()('billing.addons.endsAtPeriodEnd') }}
										</span>
									} @else if (held) {
										<span class="bridge-billing-addon-state" data-state="added" data-bridge-addon-added>{{ t()('billing.addons.added') }}</span>
										@if (canManage()) {
											<button type="button" class="bridge-btn-secondary" data-bridge-addon-remove [disabled]="busy() !== null" (click)="remove(addon)">
												{{ busy() === addon.key ? t()('billing.addons.removing') : t()('billing.addons.remove') }}
											</button>
										}
									} @else if (canManage()) {
										<button type="button" class="bridge-btn-primary" data-bridge-addon-add [disabled]="busy() !== null || !facts()?.plan" (click)="add(addon)">
											{{ busy() === addon.key ? t()('billing.addons.adding') : t()('billing.addons.add') }}
										</button>
									}
								</div>
							</li>
						}
					</ul>
				}
			</section>
		}
	`,
})
export class Addons {
	/** The section heading. @default 'Add-ons', in the screen's language */
	readonly heading = input<string | undefined>(undefined);
	/** Classes for the section (bridge-svelte's `class`). */
	readonly klass = input<string | undefined>(undefined, { alias: 'class' });
	/** Inline style for the section (bridge-svelte's `style`). */
	readonly styleText = input<string | undefined>(undefined, { alias: 'style' });

	protected readonly t = useTranslator(() => undefined);
	protected readonly errorMessage = errorMessage;
	protected readonly heldAddon = heldAddon;
	protected readonly addonPrice = addonPrice;
	protected readonly formatPrice = formatPrice;

	protected readonly canManage = canManageBilling();
	protected readonly addons = addons;
	protected readonly list = computed(() => addons().value ?? []);
	protected readonly facts = computed(() => billing().value);
	protected readonly currentPlan = computed(() => {
		const facts = this.facts();
		return facts?.plan ? (plans().value?.find((plan) => plan.key === facts.plan?.key) ?? null) : null;
	});
	protected readonly periodEnd = computed(() => formatDate(this.facts()?.periodEnd));

	// The add-on being added or taken off now, one at a time; an add waiting for its payment until the facts hold it.
	protected readonly busy = signal<string | null>(null);
	protected readonly confirming = signal<string | null>(null);
	protected readonly failure = signal<string | null>(null);
	private stopWatching: (() => void) | undefined;

	constructor() {
		effect(() => {
			const confirming = this.confirming();
			if (confirming !== null && heldAddon(this.facts(), confirming) !== null) {
				this.stopWatching?.();
				this.stopWatching = undefined;
				this.confirming.set(null);
			}
		});
		inject(DestroyRef).onDestroy(() => this.stopWatching?.());
	}

	private watch(key: string): void {
		this.stopWatching?.();
		this.confirming.set(key);
		this.stopWatching = watchPayment({
			refresh: async () => {
				await getBridge().billing.refresh();
				await billing.refresh();
			},
		});
	}

	protected async add(addon: Addon): Promise<void> {
		if (this.busy() !== null) return;
		this.busy.set(addon.key);
		this.failure.set(null);
		try {
			const change = await addAddon(addon.key);
			if (change.status === 'payment_required') {
				window.location.assign(change.checkout.url);
				return;
			}
			if (change.status === 'waiting_for_payment') this.watch(addon.key);
			await billing.refresh();
		} catch (error) {
			this.failure.set(errorMessage(error, this.t(), 'error.generic'));
		} finally {
			this.busy.set(null);
		}
	}

	protected async remove(addon: Addon): Promise<void> {
		if (this.busy() !== null) return;
		this.busy.set(addon.key);
		this.failure.set(null);
		try {
			await removeAddon(addon.key);
			await billing.refresh();
		} catch (error) {
			this.failure.set(errorMessage(error, this.t(), 'error.generic'));
		} finally {
			this.busy.set(null);
		}
	}
}
