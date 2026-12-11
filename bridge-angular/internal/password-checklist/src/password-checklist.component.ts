import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { PasswordRules } from '@nebulr-group/bridge-auth-core';
import { checklistOf, type BridgeTranslator } from '@nebulr-group/bridge-angular/internal/core';

/**
 * The app's password rules as a checklist, shown before anyone types and ticked as they type (`checklistOf`). Bridge
 * checks every rule again when the password is saved; "not a common password" and "not the app's name" are checked
 * only there, so they show without a tick. The element is bridge-svelte's `<div class="bridge-password-rules">`.
 */
@Component({
	selector: 'bridge-password-checklist',
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: { class: 'bridge-password-rules', 'data-bridge-password-rules': '', '[attr.id]': 'id() ?? null' },
	template: `
		<p class="bridge-password-rules-heading">{{ t()('rules.heading') }}</p>
		<ul>
			@for (item of items(); track item.rule) {
				<li [attr.data-bridge-rule]="item.rule" [attr.data-met]="item.met === null ? 'server' : '' + item.met">
					<span aria-hidden="true">{{ item.met === true ? '✓' : item.met === null ? '•' : '○' }}</span>
					{{ t()(item.key, item.vars) }}
				</li>
			}
		</ul>
	`,
})
export class PasswordChecklist {
	readonly rules = input<PasswordRules | null | undefined>();
	readonly password = input.required<string>();
	/** The address the password is for, when the page knows it: the "not your email address" line is ticked then. */
	readonly email = input<string | null>(null);
	readonly t = input.required<BridgeTranslator>();
	readonly id = input<string | undefined>(undefined);

	protected readonly items = computed(() => checklistOf(this.rules(), this.password(), this.email()));
}
