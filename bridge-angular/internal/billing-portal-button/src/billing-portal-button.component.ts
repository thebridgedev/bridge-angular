import { ChangeDetectionStrategy, Component, input, signal } from '@angular/core';
import { canManageBilling, errorMessage, getBridge, useTranslator } from '@nebulr-group/bridge-angular/internal/core';
import { Alert } from '@nebulr-group/bridge-angular/internal/alert';

/**
 * "Manage billing": opens the workspace's billing portal (payment method, invoices, cancelling). The portal address is
 * fetched on click, since it is short-lived. Renders only for a person with the `billingManage` flag. Put your own
 * text inside to replace the button's.
 */
@Component({
	selector: 'bridge-billing-portal-button',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [Alert],
	template: `
		@if (canManage()) {
			@if (failure()) {
				<bridge-alert variant="error">{{ failure() }}</bridge-alert>
			}
			<button
				type="button"
				class="bridge-btn-secondary bridge-billing-portal-btn"
				[class]="klass()"
				[attr.style]="styleText()"
				data-bridge-billing-portal
				[attr.data-loading]="opening()"
				[disabled]="opening()"
				(click)="openPortal()"
			>
				<ng-content>{{ label() ?? t()('billing.manage') }}</ng-content>
			</button>
		}
	`,
})
export class BillingPortalButton {
	/** The button text. @default 'Manage billing', in the screen's language */
	readonly label = input<string | undefined>(undefined);
	/** Classes for the button (bridge-svelte's `class`). */
	readonly klass = input<string | undefined>(undefined, { alias: 'class' });
	/** Inline style for the button (bridge-svelte's `style`). */
	readonly styleText = input<string | undefined>(undefined, { alias: 'style' });

	protected readonly t = useTranslator(() => undefined);
	protected readonly canManage = canManageBilling();
	protected readonly opening = signal(false);
	protected readonly failure = signal<string | null>(null);

	protected async openPortal(): Promise<void> {
		if (this.opening()) return;
		this.opening.set(true);
		this.failure.set(null);
		try {
			const { url } = await getBridge().billing.portal();
			window.location.assign(url);
		} catch (error) {
			this.failure.set(errorMessage(error, this.t(), 'error.generic'));
			this.opening.set(false);
		}
	}
}
