import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/**
 * A message in a box: an error (the default), information or success. The element is the box: its attributes are
 * bridge-svelte's `<div data-bridge-alert role="alert">`, so the stylesheet's rules for it apply as they are.
 */
@Component({
	selector: 'bridge-alert',
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: { 'data-bridge-alert': '', role: 'alert', '[attr.data-variant]': 'variant()' },
	template: '<ng-content />',
})
export class Alert {
	readonly variant = input<'error' | 'info' | 'success'>('error');
}
