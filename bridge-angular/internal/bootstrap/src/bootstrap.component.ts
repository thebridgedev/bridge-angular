import { NgComponentOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, effect, input, signal, type Type } from '@angular/core';
import { bridgeConfig, canManageBilling, clearNotice, closeUpgrade, notice, recheckRequest, upgradeRequest } from '@nebulr-group/bridge-angular/internal/core';
import { WorkspaceDeletionNotice } from '@nebulr-group/bridge-angular/internal/workspace-deletion-notice';

/**
 * Wrap the root component's content in it:
 *
 *     <bridge-bootstrap><router-outlet /></bridge-bootstrap>
 *
 * It renders the dialogs the page opens: the upgrade dialog a plan limit opens, and the "confirm it is you" dialog
 * `withRecheck()` and `confirmItIsYou()` open, and the short notice a finished step leaves (TBP-1055). While the
 * workspace waits to be deleted, its Owner sees a notice above the page with the date and Restore (TBP-1165);
 * `[deletionNotice]="false"` leaves it out for an app that shows its own.
 *
 * The route guard runs again when the session or the flags change (a sign-out in another tab, a workspace switch, a
 * flag turned off) without it: provideBridge() does that.
 */
@Component({
	selector: 'bridge-bootstrap',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [NgComponentOutlet, WorkspaceDeletionNotice],
	template: `
		@if (deletionNotice()) {
			<bridge-workspace-deletion-notice />
		}

		<ng-content />

		@if (dialogOn() && upgrade(); as request) {
			@if (customDialog() ?? upgradeDialog(); as dialog) {
				<ng-container *ngComponentOutlet="dialog; inputs: { request, upgradeHref: upgradeHref(), canUpgrade: mayUpgrade(), onclose: close }" />
			}
		}

		@if (notice(); as shown) {
			<!-- A step that went well, said where the person went on to (TBP-1055), never a page of its own. -->
			@for (id of [shown.id]; track id) {
				<div class="bridge-notice" data-bridge-notice role="status">
					<span>{{ shown.text }}</span>
					<button type="button" class="bridge-notice-close" aria-label="Close" data-bridge-notice-close (click)="clearNotice()">×</button>
				</div>
			}
		}

		@if (recheck(); as asking) {
			@if (recheckDialog(); as dialog) {
				<ng-container *ngComponentOutlet="dialog; inputs: { onconfirm: asking.confirmed, oncancel: asking.cancelled }" />
			}
		}
	`,
})
export class BridgeBootstrap {
	/** The notice an Owner sees while the workspace waits to be deleted: its date, and Restore. @default true */
	readonly deletionNotice = input(true);

	protected readonly mayUpgrade = canManageBilling();
	protected readonly upgrade = upgradeRequest;
	protected readonly recheck = recheckRequest;
	protected readonly notice = notice;
	protected readonly clearNotice = clearNotice;
	protected readonly close = closeUpgrade;
	protected readonly customDialog = computed<Type<unknown> | null>(() => {
		const chosen = bridgeConfig()?.upgradeDialog;
		return typeof chosen === 'function' ? chosen : null;
	});
	/**
	 * Bridge's two dialogs load the first time one opens, so they are not in the app's first bundle (Angular's 500 kB
	 * budget); they are bridge-svelte's UpgradeDialog and RecheckDialog.
	 */
	protected readonly upgradeDialog = signal<Type<unknown> | null>(null);
	protected readonly recheckDialog = signal<Type<unknown> | null>(null);

	constructor() {
		effect(() => {
			if (this.upgrade() === null || this.customDialog() !== null || this.upgradeDialog() !== null) return;
			void import('@nebulr-group/bridge-angular/internal/upgrade-dialog').then((m) => this.upgradeDialog.set(m.UpgradeDialog));
		});
		effect(() => {
			if (this.recheck() === null || this.recheckDialog() !== null) return;
			void import('@nebulr-group/bridge-angular/internal/recheck-dialog').then((m) => this.recheckDialog.set(m.RecheckDialog));
		});
	}

	protected readonly dialogOn = computed(() => bridgeConfig()?.upgradeDialog !== false);
	protected readonly upgradeHref = computed(() => {
		const config = bridgeConfig();
		return config?.paywall ?? `${config?.billingBase ?? '/subscription'}/plan`;
	});
}
