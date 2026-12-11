import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input, type TemplateRef } from '@angular/core';
import { peekConfig, useQuota, useTranslator, type QuotaState } from '@nebulr-group/bridge-angular/internal/core';

/** What an `atLimit` template gets: `let-quota`, the live quota. */
export interface QuotaGateAtLimitContext {
	readonly $implicit: QuotaState;
}

/**
 * `<bridge-quota-gate metric="tickets">`: the action inside is disabled once the workspace is at its plan's hard limit,
 * and an upgrade prompt shows beside it.
 *
 * ```html
 * <bridge-quota-gate metric="tickets" [atLimit]="limit">
 *   <button (click)="createTicket()">New ticket</button>
 * </bridge-quota-gate>
 * <ng-template #limit let-quota>{{ quota.used }} of {{ quota.limit }} tickets used. <a href="/subscription">Upgrade</a></ng-template>
 * ```
 *
 * Disabling is a `<fieldset disabled>` around what is inside, so every button, input, select and textarea inside is
 * disabled natively and announced as such, with no inputs to thread through your markup. Links are not form controls:
 * put a link's action behind a button.
 *
 * Never disables on "don't know yet": while the quota is loading, the plan sets no limit on the metric, or the limit is
 * metered (it bills the overage instead of blocking), what is inside is enabled. Only a known hard limit with nothing
 * left disables it.
 *
 * Decoration only. Your server refuses the write; this saves the person a click that would be refused.
 *
 * The element is bridge-svelte's `<div class="bridge-quota-gate" data-bridge-quota-gate>`; a `class` on it stays.
 */
@Component({
	selector: 'bridge-quota-gate',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [NgTemplateOutlet],
	host: {
		class: 'bridge-quota-gate',
		'data-bridge-quota-gate': '',
		'[attr.data-metric]': 'metric()',
		'[attr.data-state]': 'gateState()',
	},
	template: `
		<fieldset [disabled]="blocked()" class="bridge-quota-gate-controls" style="display: contents">
			<ng-content />
		</fieldset>
		@if (blocked()) {
			<div class="bridge-quota-gate-limit" data-bridge-quota-gate-limit role="status">
				@if (atLimit()) {
					<ng-container [ngTemplateOutlet]="atLimit()!" [ngTemplateOutletContext]="{ $implicit: quota }" />
				} @else {
					{{ t()('billing.quota.gateUsedAll', { limit: quota.limit?.toLocaleString() ?? '', metric: metric() }) }}
					<a [attr.href]="base || '/'">{{ t()('billing.upgrade') }}</a>
				}
			</div>
		}
	`,
})
export class QuotaGate {
	/** The metric's key, such as `tickets`. */
	readonly metric = input.required<string>();
	/** What to show at the limit instead of the default line. Gets the live quota (`let-quota`). */
	readonly atLimit = input<TemplateRef<QuotaGateAtLimitContext> | null | undefined>();

	protected readonly t = useTranslator(() => undefined);
	protected readonly quota = useQuota(() => this.metric());
	protected readonly base = peekConfig()?.billingBase ?? '/subscription';

	// 'loading' | 'unlimited' | 'metered' | 'available' | 'at-limit'
	protected readonly gateState = computed(() => {
		const quota = this.quota;
		if (quota.loading) return 'loading';
		if (quota.unlimited) return 'unlimited';
		if (quota.snapshot?.policy === 'metered') return 'metered';
		const atCap = (quota.remaining !== null && quota.remaining <= 0) || (quota.used !== null && quota.limit !== null && quota.used >= quota.limit);
		return atCap ? 'at-limit' : 'available';
	});
	protected readonly blocked = computed(() => this.gateState() === 'at-limit');
}
