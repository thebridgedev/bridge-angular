import { ChangeDetectionStrategy, Component, effect, ElementRef, inject, signal } from '@angular/core';
import { isDarkColour } from '@nebulr-group/bridge-angular/internal/core';
import { markA, markAReverse } from './logos';

/**
 * The passkey icon on the "Sign in with a passkey" button: FIDO Alliance's passkey icon, mark A, unchanged (TBP-1284). The
 * passkey icon is a trademark of FIDO Alliance, Inc. (provider-logos/SOURCES.md in the repository). Not exported.
 *
 * - The colour mark (black person, gold key) where the button's text is dark, FIDO's reverse mark (white person, gold key)
 *   where it is light: a dark scheme, or a primary button with light text. Never recoloured.
 * - FIDO's file has its own clear space around the mark; the negative margins put the mark itself where the other buttons'
 *   icons sit, without cropping the file.
 *
 * The element is bridge-svelte's `<img class="bridge-way-icon bridge-passkey-icon">`: the host is a holder
 * (`display: contents`) so the image sits in the button as the other icons do.
 */
@Component({
	selector: 'bridge-passkey-icon',
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `<img class="bridge-way-icon bridge-passkey-icon" [src]="lightText() ? markAReverse : markA" alt="" width="26" height="26" [attr.data-bridge-passkey-icon]="lightText() ? 'reverse' : 'colour'" />`,
})
export class PasskeyIcon {
	/** The button's text is light: FIDO's reverse mark. Dark text until the browser says. */
	protected readonly lightText = signal(false);
	protected readonly markA = markA;
	protected readonly markAReverse = markAReverse;

	constructor() {
		const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
		effect((onCleanup) => {
			const read = () => {
				const button = host.closest('button') ?? host.parentElement ?? host;
				const dark = isDarkColour(getComputedStyle(button).color);
				this.lightText.set(dark === false);
			};
			read();
			// A theme's CSS may arrive after the first paint, and the person's light or dark setting can change.
			const frame = requestAnimationFrame(read);
			const scheme = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-color-scheme: dark)') : null;
			scheme?.addEventListener?.('change', read);
			onCleanup(() => {
				cancelAnimationFrame(frame);
				scheme?.removeEventListener?.('change', read);
			});
		});
	}
}
