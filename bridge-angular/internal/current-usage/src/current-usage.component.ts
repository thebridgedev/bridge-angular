import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { billing, formatDate, usage, useTranslator } from '@nebulr-group/bridge-angular/internal/core';
import { UsageRow } from '@nebulr-group/bridge-angular/internal/usage-row';

/**
 * This period's usage of each metric the plan counts (TBP-1208): what is used, what the plan includes, a bar, and for a
 * metered metric what the extra comes to on the next invoice ("1 extra · $1.00 on the next invoice"). A hard limit
 * shows "4 of 5" without a price.
 *
 * ```html
 * <bridge-current-usage [labels]="{ qr_codes: 'QR codes' }" />
 * ```
 *
 * Each metric shows by its name in Bridge (`bridge metric set <key> --name`); `labels` names it in the app's own words
 * instead, and a metric without a name shows its key as words. The rows move by themselves, with the same live updates
 * as `QuotaBanner`. It shows nothing when the plan counts nothing, or for a person who may not read the workspace's
 * billing. Numbers only, never a gate.
 *
 * `<bridge-billing-routes>` shows it on the subscription page under the current plan; `[usage]="false"` there leaves it off.
 */
@Component({
	selector: 'bridge-current-usage',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [UsageRow],
	template: `
		@let shown = facts();
		@if (shown && metrics().length > 0) {
			<section class="bridge-billing-section" [class]="klass()" [attr.style]="styleText()" data-bridge-usage>
				<h2 class="bridge-billing-section-heading">{{ heading() ?? t()('billing.usage.heading') }}</h2>
				@if (period()) {
					<p class="bridge-billing-section-note" data-bridge-usage-period>{{ period() }}</p>
				}
				<ul class="bridge-billing-usage">
					@for (metric of metrics(); track metric) {
						<bridge-usage-row [metric]="metric" [label]="labels()?.[metric]" [name]="names()[metric]" [used]="shown.usage[metric]" />
					}
				</ul>
			</section>
		}
	`,
})
export class CurrentUsage {
	/** The section heading. @default 'Usage', in the screen's language */
	readonly heading = input<string | undefined>(undefined);
	/** Each metric's name, by its key, such as `{ qr_codes: 'QR codes' }`, over the name set in Bridge. @default the metric's name in Bridge, else the key as words */
	readonly labels = input<Readonly<Record<string, string>> | undefined>(undefined);
	/** Classes for the section (bridge-svelte's `class`). */
	readonly klass = input<string | undefined>(undefined, { alias: 'class' });
	/** Inline style for the section (bridge-svelte's `style`). */
	readonly styleText = input<string | undefined>(undefined, { alias: 'style' });

	protected readonly t = useTranslator(() => undefined);

	protected readonly facts = computed(() => billing().value);
	// The names the developer gave the metrics in Bridge, from this period's usage (for a metric without a limit, whose quota
	// read answers nothing).
	protected readonly names = computed(
		() =>
			Object.fromEntries(
				(usage().value?.metrics ?? []).flatMap((each) => {
					const name = (each as { name?: unknown }).name;
					return typeof name === 'string' && name !== '' ? [[each.metric, name]] : [];
				}),
			) as Record<string, string>,
	);
	protected readonly metrics = computed(() => {
		const facts = this.facts();
		return facts ? Object.keys(facts.limits ?? {}).sort((a, b) => a.localeCompare(b)) : [];
	});
	protected readonly period = computed(() => {
		const facts = this.facts();
		const start = formatDate(facts?.periodStart);
		const end = formatDate(facts?.periodEnd);
		return start && end ? this.t()('billing.usage.period', { start, end }) : null;
	});
}
