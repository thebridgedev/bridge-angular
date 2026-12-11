import { ChangeDetectionStrategy, Component, computed, effect, input, signal } from '@angular/core';
import type { SignInOptions } from '@nebulr-group/bridge-auth-core';
import { loadGuesser, meetsRules, strengthOf, translator, type BridgeTranslator, type Guesser } from '@nebulr-group/bridge-angular/internal/core';

/**
 * A component of its own (TBP-1086): Bridge's ready-made forms show it under a new password unless `passwordStrength` is
 * false or the app's setting hides it; an app's own form may place it, or leave it out.
 *
 * How strong a new password is: weak, fair or strong. Never "strong" for a password the app's rules refuse. The estimator
 * loads the first time a password is typed. Bridge checks the password again when it is sent.
 */
@Component({
	selector: 'bridge-password-strength',
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		@if (strength(); as strength) {
			<div class="bridge-password-strength" data-bridge-password-strength [attr.data-strength]="strength" aria-live="polite">
				<div class="bridge-password-strength-bar" aria-hidden="true"><span></span></div>
				<span>{{ words().label }}</span>
			</div>
		}
	`,
})
export class PasswordStrength {
	readonly password = input.required<string>();
	/** The app's password rules, from the sign-in options. */
	readonly rules = input<NonNullable<SignInOptions['password']> | undefined>(undefined);
	/** Words the password should not lean on: the person's email and names. */
	readonly userInputs = input<readonly string[]>([]);
	/** The words to show; the page's language unless given. */
	readonly t = input<BridgeTranslator | undefined>(undefined);

	private readonly guess = signal<Guesser | null>(null);

	constructor() {
		effect(() => {
			if (this.password() !== '' && this.guess() === null) {
				loadGuesser()
					.then((found) => this.guess.set(found))
					.catch(() => undefined);
			}
		});
	}

	private readonly email = computed(() => this.userInputs().find((each) => each.includes('@')) ?? '');
	// Until the estimator is loaded, only what the rules say: a password they refuse is weak.
	protected readonly strength = computed(() => {
		const password = this.password();
		const guess = this.guess();
		if (password === '') return null;
		if (guess === null) return meetsRules(password, this.rules(), this.email()) ? null : 'weak';
		return strengthOf(password, this.rules(), guess, this.userInputs());
	});
	protected readonly words = computed(() => {
		const t = this.t() ?? translator();
		const strength = this.strength();
		return { label: strength === null ? '' : t('password.strength.label', { strength: t(`password.strength.${strength}`) }) };
	});
}
