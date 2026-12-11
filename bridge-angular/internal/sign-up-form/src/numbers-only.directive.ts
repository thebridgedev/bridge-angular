import { DestroyRef, Directive, ElementRef, effect, inject, input } from '@angular/core';
import { numbersOnly } from '@nebulr-group/bridge-angular/internal/core';

/** bridge-svelte's `use:numbersOnly={kind}` on a field: numbers only as typed, the right keypad from `inputmode`. */
@Directive({ selector: 'input[bridgeNumbersOnly]' })
export class NumbersOnly {
	readonly kind = input<'integer' | 'number'>('integer', { alias: 'bridgeNumbersOnly' });

	constructor() {
		const action = numbersOnly(inject<ElementRef<HTMLInputElement>>(ElementRef).nativeElement, 'integer');
		effect(() => action.update(this.kind()));
		inject(DestroyRef).onDestroy(() => action.destroy());
	}
}
