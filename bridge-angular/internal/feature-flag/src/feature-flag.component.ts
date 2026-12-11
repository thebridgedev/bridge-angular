import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, contentChild, input, TemplateRef } from '@angular/core';
import { bridgeClient, flags, flagsStatus, openUpgrade, useTranslator, type BridgeMessages } from '@nebulr-group/bridge-angular/internal/core';

/** What `fallback` learns about why the feature is off. */
export interface FeatureFlagOffInfo {
	/** `plan`: an upgrade would turn it on. `off`: anything else. Undefined while results load. */
	readonly reason: 'plan' | 'off' | undefined;
	/** With `plan`: the plan feature the rule needs. */
	readonly entitlement: string | null;
	/** Bridge's own words for which part of the rule decided, when it says. */
	readonly why: string | null;
	/** Opens the upgrade dialog. Call it from a click. */
	readonly openUpgrade: () => void;
}

/** The context the `fallback` template gets: `let-value` and `let-off="off"`. */
export interface FeatureFlagFallbackContext<T = boolean> {
	readonly $implicit: T;
	readonly off: FeatureFlagOffInfo;
}

/**
 * Shows what is inside when a flag is on, and `fallback` when it is off.
 *
 * `fallback` learns why the feature is off: `reason` is `'plan'` when the flag's rule needs a plan feature the workspace
 * lacks (with `entitlement` naming it), `'off'` otherwise, and `openUpgrade()` opens the upgrade dialog. With `upgrade`
 * and no `fallback`, a feature off because of the plan shows a small upgrade prompt in its place.
 *
 * ```html
 * <bridge-feature-flag key="reports"><app-reports /></bridge-feature-flag>
 *
 * <!-- made only while the flag is on, with its value: -->
 * <bridge-feature-flag key="theme"><ng-template let-value>Theme {{ value }}</ng-template></bridge-feature-flag>
 * ```
 */
@Component({
	selector: 'bridge-feature-flag',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [NgTemplateOutlet],
	template: `
		@if (on()) {
			@if (children()) {
				<ng-container [ngTemplateOutlet]="children()!" [ngTemplateOutletContext]="{ $implicit: value() }" />
			} @else {
				<ng-content />
			}
		} @else if (fallback()) {
			<ng-container [ngTemplateOutlet]="fallback()!" [ngTemplateOutletContext]="{ $implicit: value(), off: off() }" />
		} @else if (upgrade() && off().reason === 'plan') {
			<button type="button" class="bridge-btn bridge-btn-outline" [attr.data-bridge-feature-upgrade]="key()" (click)="off().openUpgrade()">
				{{ t()('feature.upgrade') }}
			</button>
		}
	`,
})
export class FeatureFlag<T = boolean> {
	readonly key = input.required<string>();
	/** The value while Bridge gave none. @default false */
	readonly defaultValue = input<T>(false as T);
	/** Show an upgrade prompt when the plan is why it is off and there is no `fallback`. */
	readonly upgrade = input(false);
	/** Shown while the flag is off, with its value and why (`FeatureFlagFallbackContext`). */
	readonly fallback = input<TemplateRef<FeatureFlagFallbackContext<T>> | null | undefined>();
	readonly messages = input<BridgeMessages | undefined>(undefined);

	/** An `<ng-template>` inside: made only while the flag is on (what is inside otherwise is made at once and shown then). */
	protected readonly children = contentChild<TemplateRef<{ $implicit: T }>>(TemplateRef);
	protected readonly t = useTranslator(() => this.messages());

	protected readonly value = computed<T>(() => {
		flags();
		const client = bridgeClient();
		return client === null ? this.defaultValue() : client.flags.get<T>(this.key(), this.defaultValue());
	});
	protected readonly on = computed(() => {
		const value = this.value();
		return typeof value === 'boolean' ? value : value !== this.defaultValue() && value !== null && value !== undefined;
	});
	protected readonly off = computed((): FeatureFlagOffInfo => {
		flags();
		const key = this.key();
		const why = bridgeClient()?.flags.reason(key) ?? null;
		const entitlement = why?.entitlement ?? null;
		const status = flagsStatus();
		const loaded = status === 'ready' || status === 'error';
		return {
			reason: !loaded ? undefined : entitlement !== null ? 'plan' : 'off',
			entitlement,
			why: why?.why ?? null,
			openUpgrade: () => openUpgrade({ kind: 'feature', flag: key, entitlement }),
		};
	});
}
