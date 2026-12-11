import { ChangeDetectionStrategy, Component, computed, effect, input, signal } from '@angular/core';
import type { PasswordRules } from '@nebulr-group/bridge-auth-core';
import { getBridge, passwordHintOf, type BridgeTranslator } from '@nebulr-group/bridge-angular/internal/core';

/**
 * The one short line under a new password's field (TBP-1045), in place of a list of rules: the main rule before anything is
 * typed, then only the first rule the password still breaks, as what to do. With `problem` (the form was sent and something
 * blocks it: a rule, or Bridge's answer such as a leaked password), that message shows instead, as an error.
 *
 * The element is bridge-svelte's `<p>`: `class="bridge-field-error"` with a problem, `class="bridge-password-hint"` with a
 * hint, hidden with neither. Other `data-` attributes put on the element stay on the message.
 */
@Component({
	selector: 'bridge-password-hint',
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: {
		'[class.bridge-field-error]': 'shown() === "problem"',
		'[class.bridge-password-hint]': 'shown() === "hint" || shown() === "leaked"',
		'[attr.id]': 'shown() === null ? null : id()',
		'[attr.role]': 'shown() === "problem" ? "alert" : null',
		'[attr.aria-live]': 'shown() === "hint" || shown() === "leaked" ? "polite" : null',
		'[attr.data-bridge-field-error]': 'shown() === "problem" ? "password" : null',
		'[attr.data-bridge-password-hint]': 'shown() === "problem" ? "problem" : shown() === "hint" ? hint()!.kind : shown() === "leaked" ? "leaked" : null',
		'[attr.data-mode]': 'shown() === "leaked" ? mode() : null',
		'[attr.hidden]': 'shown() === null ? "" : null',
	},
	template: `{{ text() }}`,
})
export class PasswordHint {
	readonly rules = input<PasswordRules | null | undefined>();
	readonly password = input.required<string>();
	/** The address the password is for, when the page knows it. */
	readonly email = input<string | null>(null);
	/** What blocks the form at the password, once it was sent. */
	readonly problem = input<string | null | undefined>(null);
	readonly t = input.required<BridgeTranslator>();
	/** The id the field's aria-describedby names. */
	readonly id = input.required<string>();

	protected readonly hint = computed(() => passwordHintOf(this.rules(), this.password(), this.email()));

	// TBP-1046: on Warn or Block, a password that meets the rules is checked against public leaks as it is typed (a moment after
	// the last key; only the first five characters of its SHA-1 leave the browser). Warn says so and stops nobody; Block says to
	// choose another, and Bridge refuses it when sent. Off, or an older Bridge that does not say, checks nothing here.
	protected readonly mode = computed(() => (this.rules() as { readonly leakedPasswords?: string } | null | undefined)?.leakedPasswords);
	private readonly leakedFor = signal<string | null>(null);

	constructor() {
		effect((onCleanup) => {
			const typed = this.password();
			const mode = this.mode();
			if ((mode !== 'warn' && mode !== 'refuse') || typed === '' || passwordHintOf(this.rules(), typed, this.email()) !== null) return;
			let alive = true;
			const timer = setTimeout(() => {
				const check = (getBridge().password as { leaked?: (password: string) => Promise<boolean | null> }).leaked;
				if (typeof check !== 'function') return;
				void check(typed).then((found) => {
					if (alive && found === true) this.leakedFor.set(typed);
				});
			}, 350);
			onCleanup(() => {
				alive = false;
				clearTimeout(timer);
			});
		});
	}

	private readonly leaked = computed(() => this.leakedFor() !== null && this.leakedFor() === this.password());
	protected readonly shown = computed<'problem' | 'hint' | 'leaked' | null>(() => (this.problem() ? 'problem' : this.hint() ? 'hint' : this.leaked() ? 'leaked' : null));
	protected readonly text = computed(() => {
		const t = this.t();
		switch (this.shown()) {
			case 'problem':
				return this.problem();
			case 'hint':
				return t(this.hint()!.key, this.hint()!.vars);
			case 'leaked':
				return this.mode() === 'refuse' ? t('password.leaked.refuse') : t('password.leaked.inline');
			default:
				return '';
		}
	});
}
