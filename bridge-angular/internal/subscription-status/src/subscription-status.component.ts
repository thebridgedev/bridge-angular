import { ChangeDetectionStrategy, Component, computed } from '@angular/core';
import { billing, errorMessage, statusBadge, useTranslator } from '@nebulr-group/bridge-angular/internal/core';

/**
 * The workspace's plan name and a status badge (trial, active, past due, ending, canceled), from the billing facts. It
 * follows plan changes on its own: the facts are fetched again on every billing change.
 *
 * The element is bridge-svelte's `<span class="bridge-subscription-status" data-bridge-subscription-status>`; a
 * `class` or `style` on it stays.
 */
@Component({
	selector: 'bridge-subscription-status',
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: {
		class: 'bridge-subscription-status',
		'data-bridge-subscription-status': '',
		'[attr.data-state]': 'view()',
		'[attr.data-status]': 'facts()?.status',
	},
	template: `
		@if (view() === 'loading') {
			<span class="bss-loading">{{ t()('billing.loading') }}</span>
		} @else if (view() === 'error') {
			<span class="bss-error" [attr.title]="errorMessage(billing().error, t(), 'error.generic')">{{ t()('billing.status.unavailable') }}</span>
		} @else if (facts()?.plan) {
			<span class="bss-plan">{{ facts()!.plan!.name }}</span>
			@if (badge()) {
				<span class="bss-badge" [attr.data-status]="badge()!.status">{{ badge()!.label }}</span>
			}
		} @else {
			<span class="bss-empty">{{ t()('billing.status.none') }}</span>
		}
	`,
})
export class SubscriptionStatus {
	protected readonly t = useTranslator(() => undefined);
	protected readonly errorMessage = errorMessage;
	protected readonly billing = billing;
	protected readonly facts = computed(() => billing().value);
	protected readonly view = computed(() => {
		const facts = this.facts();
		return facts ? (facts.plan ? 'plan' : 'empty') : billing().error ? 'error' : 'loading';
	});
	protected readonly badge = computed(() => {
		this.t(); // its words follow the screen's language
		const facts = this.facts();
		return facts ? statusBadge(facts) : null;
	});
}
