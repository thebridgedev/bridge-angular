import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/** The busy spinner. The element is bridge-svelte's `<span data-bridge-spinner>`, sized by `size` (px). */
@Component({
	selector: 'bridge-spinner',
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: { 'data-bridge-spinner': '', '[style.width.px]': 'size()', '[style.height.px]': 'size()' },
	template: '',
})
export class Spinner {
	readonly size = input(24);
}
