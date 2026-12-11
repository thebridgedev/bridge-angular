import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, input, type TemplateRef } from '@angular/core';

/**
 * The frame of every sign-in form: an optional heading and description, then the form. Pass `heading` null and
 * `description` null when your page writes its own title; each is suppressed on its own. `logo` is the app's logo above
 * them, from its sign-in options (none when the app has none). The element is bridge-svelte's `<div data-bridge-auth-form>`.
 */
@Component({
	selector: 'bridge-auth-form-wrapper',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [NgTemplateOutlet],
	host: { 'data-bridge-auth-form': '' },
	template: `
		@if (logo()) {
			<img class="bridge-app-logo" [src]="logo()" alt="" referrerpolicy="no-referrer" data-bridge-app-logo />
		}
		@if (headingSnippet()) {
			<ng-container [ngTemplateOutlet]="headingSnippet()!" />
		} @else if (heading()) {
			<h2 class="bridge-auth-heading">{{ heading() }}</h2>
		}
		@if (descriptionSnippet()) {
			<ng-container [ngTemplateOutlet]="descriptionSnippet()!" />
		} @else if (description()) {
			<p class="bridge-step-desc">{{ description() }}</p>
		}
		<ng-content />
	`,
})
export class AuthFormWrapper {
	/** Heading text. `null` or `''` renders none. */
	readonly heading = input<string | null | undefined>();
	readonly headingSnippet = input<TemplateRef<unknown> | null | undefined>();
	/** The line under the heading. `null` or `''` renders none. */
	readonly description = input<string | null | undefined>();
	/** The line under the heading, with markup. Wins over `description`. */
	readonly descriptionSnippet = input<TemplateRef<unknown> | null | undefined>();
	/** The app's logo, drawn above the heading. `null` draws none. */
	readonly logo = input<string | null | undefined>(null);
}
