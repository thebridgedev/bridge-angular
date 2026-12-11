import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';

/** The page that opens an email link tells the browser not to pass its address on to other sites (bridge-svelte's `<svelte:head>` meta). */
@Component({
	selector: 'bridge-no-referrer',
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: '',
})
export class NoReferrer {
	constructor() {
		const document = inject(DOCUMENT);
		const meta = document.createElement('meta');
		meta.name = 'referrer';
		meta.content = 'no-referrer';
		document.head.appendChild(meta);
		inject(DestroyRef).onDestroy(() => meta.remove());
	}
}
