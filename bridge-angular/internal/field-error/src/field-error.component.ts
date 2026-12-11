import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/**
 * What blocks a field, said under it in plain words (TBP-1085): our own message, never the browser's bubble. The field
 * points at it with `aria-describedby="{id}"` and `aria-invalid`. Nothing is drawn when there is no message: the element
 * is bridge-svelte's `<p class="bridge-field-error">` only while there is one, and hidden otherwise.
 */
@Component({
	selector: 'bridge-field-error',
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: {
		'[class.bridge-field-error]': '!!message()',
		'[attr.id]': 'message() ? id() : null',
		'[attr.role]': 'message() ? "alert" : null',
		'[attr.data-bridge-field-error]': 'message() ? field() : null',
		'[attr.hidden]': 'message() ? null : ""',
	},
	template: '{{ message() }}',
})
export class FieldError {
	/** The id the field's aria-describedby names. */
	readonly id = input.required<string>();
	/** The field's name, for tests and styling (`data-bridge-field-error`). */
	readonly field = input.required<string>();
	readonly message = input<string | null | undefined>(null);
}
