import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, contentChild, input, TemplateRef } from '@angular/core';
import { entitlements } from '@nebulr-group/bridge-angular/internal/core';

/**
 * `<bridge-entitled to="analytics">`: what is inside renders when the plan has the feature, the `fallback` template
 * when it does not.
 *
 * ```html
 * <bridge-entitled to="analytics" [fallback]="upgrade">
 *   <app-analytics-panel />
 * </bridge-entitled>
 * <ng-template #upgrade><a href="/subscription">Upgrade for analytics</a></ng-template>
 * ```
 *
 * Until Bridge has answered (`entitlements().ready`) it renders neither, only the optional `loading` template, so a
 * cold start never flashes the upgrade prompt at a paying workspace, nor the paid feature at a free one. Put the
 * content in an `<ng-template>` inside to have it made only while the plan has the feature.
 *
 * It reads the flag `bridge:billing.entitlement.<to>`, as `entitlements().can('analytics')` does. To show something for
 * a flag in general, with its reason, use `<bridge-feature-flag key>`.
 */
@Component({
	selector: 'bridge-entitled',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [NgTemplateOutlet],
	template: `
		@if (!state().ready) {
			@if (loading()) {
				<ng-container [ngTemplateOutlet]="loading()!" />
			}
		} @else if (state().can(to())) {
			@if (children()) {
				<ng-container [ngTemplateOutlet]="children()!" />
			} @else {
				<ng-content />
			}
		} @else if (fallback()) {
			<ng-container [ngTemplateOutlet]="fallback()!" />
		}
	`,
})
export class Entitled {
	/** The plan feature's key, such as `analytics`. */
	readonly to = input.required<string>();
	/** Rendered when Bridge has answered and the plan does not have `to`. */
	readonly fallback = input<TemplateRef<unknown> | null | undefined>();
	/** Rendered until Bridge has answered. Nothing by default. */
	readonly loading = input<TemplateRef<unknown> | null | undefined>();

	/** An `<ng-template>` inside: made only while the plan has `to` (what is inside otherwise is made at once and shown then). */
	protected readonly children = contentChild<TemplateRef<unknown>>(TemplateRef);
	protected readonly state = entitlements;
}
