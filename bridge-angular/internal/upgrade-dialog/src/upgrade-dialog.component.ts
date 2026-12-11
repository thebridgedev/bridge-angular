import { ChangeDetectionStrategy, Component, computed, effect, type ElementRef, input, viewChild } from '@angular/core';
import { sanitizeReturnTo } from '@nebulr-group/bridge-auth-core';
import { keep, textParts, useTranslator, type TextPart, type UpgradeRequest } from '@nebulr-group/bridge-angular/internal/core';

/**
 * The dialog a plan limit or a missing plan feature opens. The bootstrap renders it whenever a request is open (a 402
 * through `bridgeFetch`, or an upgrade prompt). A person who may manage billing (the `billingManage` flag) gets a link
 * to the plan page; anyone else is told to ask the owner.
 */
@Component({
	selector: 'bridge-upgrade-dialog',
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		<dialog
			#dialog
			class="bridge-team-dialog bridge-upgrade-dialog"
			[class]="klass()"
			[attr.style]="styleText()"
			data-bridge-upgrade-dialog
			[attr.data-variant]="request().kind"
			[attr.data-metric]="request().metric ?? null"
			[attr.data-feature]="request().entitlement ?? request().flag ?? null"
			aria-labelledby="bridge-upgrade-dialog-title"
			(close)="onclose()()"
		>
			<div class="bridge-team-dialog-content">
				@if (request().kind === 'feature') {
					<h3 id="bridge-upgrade-dialog-title" class="bridge-team-dialog-title">{{ t()('billing.upgrade.featureTitle') }}</h3>
					<p class="bridge-team-dialog-message" data-bridge-upgrade-dialog-message [attr.data-variant]="canUpgrade() ? 'admin' : 'member'">
						{{ canUpgrade() ? t()('billing.upgrade.featureAdmin') : t()('billing.upgrade.featureMember') }}
					</p>
				} @else {
					<h3 id="bridge-upgrade-dialog-title" class="bridge-team-dialog-title">{{ t()('billing.upgrade.limitTitle') }}</h3>
					<p class="bridge-team-dialog-message" data-bridge-upgrade-dialog-message [attr.data-variant]="canUpgrade() ? 'admin' : 'member'">
						@if (hasNumbers() && request().metric) {
							@for (part of usedParts(); track $index) {@if (isText(part)) {{{ part.text }}} @else if (part.value === 'metric') {<strong data-bridge-upgrade-dialog-metric>{{ valueOf(part.value) }}</strong>} @else {<strong>{{ valueOf(part.value) }}</strong>}}
						} @else if (request().metric) {
							@for (part of reachedParts(); track $index) {@if (isText(part)) {{{ part.text }}} @else {<strong data-bridge-upgrade-dialog-metric>{{ valueOf(part.value) }}</strong>}}
						} @else {
							{{ t()('billing.upgrade.reached') }}
						}
						{{ canUpgrade() ? t()('billing.upgrade.limitAdmin') : t()('billing.upgrade.limitMember') }}
					</p>
				}
				<div class="bridge-team-dialog-actions">
					@if (canUpgrade()) {
						<button type="button" class="bridge-btn bridge-btn-secondary" (click)="onclose()()">{{ t()('billing.upgrade.notNow') }}</button>
						<a class="bridge-btn bridge-btn-primary" [attr.href]="href()" data-bridge-upgrade-dialog-cta (click)="onclose()()">{{ t()('billing.upgrade.cta') }}</a>
					} @else {
						<button type="button" class="bridge-btn bridge-btn-primary" (click)="onclose()()">{{ t()('billing.upgrade.ok') }}</button>
					}
				</div>
			</div>
		</dialog>
	`,
})
export class UpgradeDialog {
	readonly request = input.required<UpgradeRequest>();
	/** The plan page. */
	readonly upgradeHref = input.required<string>();
	/** Whether this person may change the plan: the `billingManage` flag. */
	readonly canUpgrade = input.required<boolean>();
	readonly onclose = input.required<() => void>();
	/** Classes for the dialog (bridge-svelte's `class`). */
	readonly klass = input<string | undefined>(undefined, { alias: 'class' });
	/** Inline style for the dialog (bridge-svelte's `style`). */
	readonly styleText = input<string | undefined>(undefined, { alias: 'style' });

	protected readonly t = useTranslator(() => undefined);
	private readonly dialog = viewChild<ElementRef<HTMLDialogElement>>('dialog');

	constructor() {
		effect(() => {
			const dialog = this.dialog()?.nativeElement;
			// A browser always has showModal; a DOM without it (a test's) shows the dialog as it is.
			if (dialog && !dialog.open && typeof dialog.showModal === 'function') dialog.showModal();
		});
	}

	protected readonly hasNumbers = computed(() => typeof this.request().used === 'number' && typeof this.request().limit === 'number');
	// A link from the request is used only when it is a path on this site.
	protected readonly href = computed(() => sanitizeReturnTo(this.request().upgradeHref) ?? this.upgradeHref());
	// The numbers and the metric are in bold wherever the language puts them.
	protected readonly usedParts = computed(() => textParts(this.t()('billing.upgrade.usedOf', keep(['used', 'limit', 'metric'])), ['used', 'limit', 'metric']));
	protected readonly reachedParts = computed(() => textParts(this.t()('billing.upgrade.reachedMetric', keep(['metric'])), ['metric']));

	protected isText(part: TextPart): part is { readonly text: string } {
		return 'text' in part;
	}

	protected valueOf(name: string): string {
		const request = this.request();
		return name === 'used' ? (request.used?.toLocaleString() ?? '') : name === 'limit' ? (request.limit?.toLocaleString() ?? '') : (request.metric ?? '');
	}
}
