import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { QuotaSnapshot } from '@nebulr-group/bridge-auth-core';
import { canManageBilling, peekConfig, quotaBannerCopy, quotaBannerState, useQuota, useTranslator } from '@nebulr-group/bridge-angular/internal/core';

/**
 * A banner for one metric nearing or at its plan limit:
 *
 * ```html
 * <bridge-quota-banner metric="projects" label="Projects" />
 * ```
 *
 * Renders nothing while the metric has no limit or is below 80% of it. It moves by itself: Bridge's quota notices read
 * the numbers again. It shows numbers only and blocks nothing: whether something is allowed is a flag. A person with
 * the `billingManage` flag gets an Upgrade link; anyone else is told to contact the workspace owner. A metered limit
 * shows the overage instead of a warning.
 */
@Component({
	selector: 'bridge-quota-banner',
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		@let shot = snapshot();
		@if (state() !== 'hidden' && shot) {
			<div
				class="bridge-quota-banner"
				[class]="klass()"
				[attr.style]="styleText()"
				data-bridge-quota-banner
				[attr.data-metric]="metric()"
				[attr.data-state]="state()"
				[attr.data-severity]="critical() ? 'critical' : 'warn'"
				[attr.role]="critical() ? 'alert' : 'status'"
				[attr.aria-live]="critical() ? 'assertive' : 'polite'"
				[attr.aria-label]="t()('billing.quota.aria', { name: name(), percent: percent() })"
			>
				<div class="bqb-content">
					<strong class="bqb-title">{{ copy().title }}</strong>
					<span class="bqb-body">{{ copy().body }}</span>
					@if (shot.limit > 0) {
						<div class="bqb-meter" aria-hidden="true">
							<div class="bqb-meter-fill" [style.width.%]="percent()"></div>
						</div>
					}
				</div>
				@if (copy().cta && canManage()) {
					<a class="bqb-cta" [attr.href]="href()" data-bridge-quota-banner-cta (click)="handleAction($event)">{{ copy().cta }}</a>
				}
			</div>
		}
	`,
})
export class QuotaBanner {
	/** The metric to watch, such as `projects`. */
	readonly metric = input.required<string>();
	/** The metric's name in the copy. @default the metric key */
	readonly label = input<string | undefined>(undefined);
	/** Where Upgrade goes. @default the subscription page */
	readonly actionHref = input<string | undefined>(undefined);
	/** Replaces Upgrade's navigation. */
	readonly onActionClick = input<((snapshot: QuotaSnapshot) => void) | undefined>(undefined);
	/** Classes for the banner (bridge-svelte's `class`). */
	readonly klass = input<string | undefined>(undefined, { alias: 'class' });
	/** Inline style for the banner (bridge-svelte's `style`). */
	readonly styleText = input<string | undefined>(undefined, { alias: 'style' });

	protected readonly t = useTranslator(() => undefined);
	private readonly base = peekConfig()?.billingBase ?? '/subscription';
	protected readonly canManage = canManageBilling();
	private readonly quota = useQuota(() => this.metric());

	protected readonly snapshot = computed(() => this.quota.snapshot);
	protected readonly state = computed(() => quotaBannerState(this.snapshot()));
	protected readonly critical = computed(() => {
		const state = this.state();
		return state === 'critical' || state === 'reached' || state === 'over';
	});
	protected readonly name = computed(() => this.label() ?? this.snapshot()?.label ?? this.metric());
	protected readonly percent = computed(() => {
		const snapshot = this.snapshot();
		return snapshot && snapshot.limit > 0 ? Math.min(100, Math.round((snapshot.used / snapshot.limit) * 100)) : 0;
	});
	protected readonly href = computed(() => this.actionHref() ?? (this.base || '/'));
	protected readonly copy = computed(() => {
		this.t(); // its words follow the screen's language
		return quotaBannerCopy(this.snapshot(), this.canManage(), this.name());
	});

	protected handleAction(event: MouseEvent): void {
		const onActionClick = this.onActionClick();
		const snapshot = this.snapshot();
		if (!onActionClick || !snapshot) return;
		event.preventDefault();
		onActionClick(snapshot);
	}
}
