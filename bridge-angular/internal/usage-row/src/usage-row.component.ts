import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { metricName, unlimitedUsageLine, usageLine, useQuota } from '@nebulr-group/bridge-angular/internal/core';

/**
 * One metric's row in `CurrentUsage`, live from the quota store. Internal: not exported.
 */
@Component({
	selector: 'bridge-usage-row',
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		@let row = line();
		<li
			class="bridge-billing-usage-row"
			[attr.data-bridge-usage-row]="metric()"
			[attr.data-state]="row?.state ?? 'loading'"
			[attr.data-policy]="policy()"
		>
			<div class="bridge-billing-usage-head">
				<span class="bridge-billing-usage-name">{{ label() }}</span>
				<span class="bridge-billing-usage-amount" data-bridge-usage-amount>{{ row ? row.amount : '…' }}</span>
			</div>
			@if (row && row.percent !== null) {
				<div
					class="bridge-billing-usage-meter"
					role="progressbar"
					[attr.aria-label]="label() + ': ' + row.amount"
					[attr.aria-valuemin]="0"
					[attr.aria-valuemax]="100"
					[attr.aria-valuenow]="row.percent"
				>
					<div class="bridge-billing-usage-meter-fill" [style.width.%]="row.percent"></div>
				</div>
			}
			@if (row?.note) {
				@if (row!.state === 'full') {
					<span class="bridge-billing-usage-badge" data-bridge-usage-note>{{ row!.note }}</span>
				} @else {
					<span class="bridge-billing-usage-note" data-bridge-usage-note>{{ row!.note }}</span>
				}
			}
		</li>
	`,
})
export class UsageRow {
	readonly metric = input.required<string>();
	/** The app's own name for the metric, over everything else. */
	readonly own = input<string | undefined>(undefined, { alias: 'label' });
	/** The metric's name in Bridge, from this period's usage, when the quota read has none (a metric without a limit). */
	readonly name = input<string | undefined>(undefined);
	/** What the billing facts say is used, for a metric without a limit (the quota read answers nothing for it). */
	readonly used = input<number | undefined>(undefined);

	private readonly quota = useQuota(() => this.metric());
	// The app's word, else the name set in Bridge (the quota read's label, which is the key when there is none), else the key as words.
	protected readonly label = computed(() => {
		const snapshot = this.quota.snapshot;
		return this.own() ?? (snapshot && snapshot.label !== this.metric() ? snapshot.label : undefined) ?? this.name() ?? metricName(this.metric());
	});
	protected readonly line = computed(() => (this.quota.snapshot ? usageLine(this.quota.snapshot) : this.quota.unlimited ? unlimitedUsageLine(this.used()) : null));
	protected readonly policy = computed(() => this.quota.snapshot?.policy ?? (this.quota.unlimited ? 'none' : undefined));
}
