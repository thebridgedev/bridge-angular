import { ChangeDetectionStrategy, Component, input, signal } from '@angular/core';
import { getBridge, useTranslator, type BridgeMessages } from '@nebulr-group/bridge-angular/internal/core';

/**
 * Signs out here, in every tab, and at Bridge, then goes where you chose:
 *
 * - nothing set: where the app's settings on Bridge say (its sign-out address, or Bridge's sign-in page when its
 *   users sign in there), else the app's own sign-in page (`auth.afterSignOut`);
 * - `redirectTo="/goodbye"`: another page, only on this page's address or one of the app's addresses as Bridge
 *   lists them; any other address is refused and the default is used;
 * - `silent`: stay here, signed out, with no page reload, so your page shows its own signed-out view.
 *
 * The `signed-out` event reaches everything that listens in every case, and the session ends at Bridge, so a copied
 * token stops working. Pass `onSignOut` to run your own code instead of going anywhere. Put your own label inside.
 */
@Component({
	selector: 'bridge-sign-out-button',
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		<button type="button" [class]="klass()" [attr.style]="styleText()" data-bridge-sign-out [attr.data-loading]="busy()" [disabled]="busy()" (click)="signOut()">
			<ng-content>{{ t()('action.signOut') }}</ng-content>
		</button>
	`,
})
export class SignOutButton {
	readonly redirectTo = input<string | undefined>(undefined);
	/** Stay where the person is. */
	readonly silent = input(false);
	readonly onSignOut = input<(() => void) | undefined>(undefined);
	readonly messages = input<BridgeMessages | undefined>(undefined);
	/** Classes for the button (bridge-svelte's `class`). */
	readonly klass = input<string | undefined>(undefined, { alias: 'class' });
	/** Inline style for the button (bridge-svelte's `style`). */
	readonly styleText = input<string | undefined>(undefined, { alias: 'style' });

	protected readonly t = useTranslator(() => this.messages());
	protected readonly busy = signal(false);

	protected async signOut(): Promise<void> {
		if (this.busy()) return;
		this.busy.set(true);
		const redirectTo = this.redirectTo();
		const onSignOut = this.onSignOut();
		try {
			// With your own `onSignOut` and no address, the page stays and your code decides what comes next.
			await getBridge().logout({ ...(redirectTo === undefined ? {} : { redirectTo }), ...(this.silent() || (onSignOut !== undefined && redirectTo === undefined) ? { silent: true } : {}) });
		} finally {
			this.busy.set(false);
		}
		onSignOut?.();
	}
}
