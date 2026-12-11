import { ChangeDetectionStrategy, Component, computed, DestroyRef, Directive, effect, ElementRef, inject, input, signal, untracked, viewChild, type TemplateRef } from '@angular/core';
import { fieldProblems, type Me, type UserLanguage } from '@nebulr-group/bridge-auth-core';
import {
	detailsChange,
	errorMessage,
	focusFirstProblem,
	formOf,
	isProfileLanguage,
	looksLikeEmail,
	me,
	numbersOnly,
	PROFILE_LANGUAGES,
	saveDetails,
	setUserLocale,
	showPressed,
	shownFields,
	useTranslator,
	workspace,
	type BridgeMessages,
	type DetailsForm,
} from '@nebulr-group/bridge-angular/internal/core';
import { ConnectedTools } from '@nebulr-group/bridge-angular/internal/connected-tools';
import { Alert } from '@nebulr-group/bridge-angular/internal/alert';
import { Spinner } from '@nebulr-group/bridge-angular/internal/spinner';
import { EmailSettings } from '@nebulr-group/bridge-angular/internal/email-settings';
import { LeaveWorkspace } from '@nebulr-group/bridge-angular/internal/leave-workspace';
import { ProfileSecuritySettings } from '@nebulr-group/bridge-angular/internal/profile-security-settings';

/** bridge-svelte's `use:numbersOnly`: keeps the field to numbers as they are typed or pasted (TBP-1085). */
@Directive({ selector: 'input[bridgeNumbersOnly]' })
export class NumbersOnly {
	readonly bridgeNumbersOnly = input<'integer' | 'number'>('integer');
	private readonly action = numbersOnly(inject<ElementRef<HTMLInputElement>>(ElementRef).nativeElement, untracked(() => this.bridgeNumbersOnly()));

	constructor() {
		effect(() => this.action.update(this.bridgeNumbersOnly()));
		inject(DestroyRef).onDestroy(() => this.action.destroy());
	}
}

/** The built-in phone number's key among the problems, apart from any own field's label. */
const PHONE_KEY = '\u0000phoneNumber';

/**
 * My profile: a ready-made page where a signed-in person sees and changes their own details and security.
 *
 *   <bridge-my-profile />
 *
 * Details: their names (unless the app collects none: `[names]="false"`), the app's own fields that Bridge sends with the
 * profile (editable where the app lets the person change them, read-only otherwise; a value Bridge refuses shows
 * Bridge's reason under its own field), and their own language, one of the 12 screen languages. A saved change shows at
 * once: the page switches to the chosen language, and `<bridge-profile-name>` and every `me` reader see the new values.
 *
 * Email: the address they sign in with and "Change email" (`<bridge-email-settings>`), or "Managed by Google" for an
 * address a provider manages.
 *
 * Security settings: two-step verification and changing the password (the ready-made `<bridge-security-settings>`), the
 * emailed password link and passkeys; `securityExtra` adds more below them.
 *
 * Connected tools: the AI assistants and command-line tools signed in to their account, each with Disconnect (the
 * ready-made `<bridge-connected-tools>`).
 *
 * Remove my user (TBP-1148): the person removes their own user from the workspace they are signed in to, and only that
 * one; their other workspaces stay. The workspace's only Owner is refused.
 *
 * The element is bridge-svelte's `<div class="bridge-my-profile">`: `class` and `style` put on it stay on it.
 */
@Component({
	selector: 'bridge-my-profile',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [NumbersOnly, ConnectedTools, Alert, Spinner, EmailSettings, LeaveWorkspace, ProfileSecuritySettings],
	host: { class: 'bridge-my-profile', 'data-bridge-my-profile': '', '[attr.lang]': 'language() ?? null' },
	templateUrl: './my-profile.component.html',
})
export class MyProfile {
	/** The page's heading. @default "My profile"; `null` for none */
	readonly heading = input<string | null | undefined>(undefined);
	/** Whether the app collects names: false shows no name fields. @default true */
	readonly names = input(true);
	/** Whether the profile shows the phone number. @default false */
	readonly phone = input(false);
	/** Whether to show the Security settings. @default true */
	readonly showSecurity = input(true);
	/** More security settings, below the password and passkeys. */
	readonly securityExtra = input<TemplateRef<unknown> | null | undefined>();
	/** Called after the details were saved. */
	readonly onSave = input<((profile: Omit<Me, 'workspaces'>) => void) | undefined>(undefined);
	/** Called when the person chose another language and it was saved: switch the app's own language too, if it has one. */
	readonly onLanguageChange = input<((language: UserLanguage | null) => void) | undefined>(undefined);
	readonly onError = input<((error: unknown) => void) | undefined>(undefined);
	readonly messages = input<BridgeMessages | undefined>(undefined);

	protected readonly PHONE_KEY = PHONE_KEY;
	protected readonly PROFILE_LANGUAGES = PROFILE_LANGUAGES;
	protected readonly errorMessage = errorMessage;
	protected readonly meState = me;

	// The person's own language, once saved: this page shows in it at once.
	protected readonly language = signal<string | null>(null);
	protected readonly t = useTranslator(() => this.messages(), () => this.language());

	protected readonly base = signal<Me | null>(null);
	protected readonly form = signal<DetailsForm>({ firstName: '', lastName: '', phoneNumber: '', language: '', fields: {} });
	protected readonly saving = signal(false);
	protected readonly failure = signal<string | null>(null);
	protected readonly saved = signal(false);
	// Why Bridge refused each of the app's fields, by label, from the last save; a field's goes when it is edited.
	protected readonly problems = signal<Record<string, string>>({});

	protected readonly fields = computed(() => {
		const base = this.base();
		return base === null ? [] : shownFields(base);
	});
	/** The workspace the person is signed in to, named from their profile while the workspace list loads. */
	protected readonly here = computed(() => {
		const current = workspace();
		return current === null ? null : { id: current.id, name: current.name ?? this.base()?.workspaces.find((each) => each.id === current.id)?.name ?? null };
	});
	private readonly change = computed(() => {
		const base = this.base();
		return base === null ? {} : detailsChange(base, this.form(), { names: this.names(), phone: this.phone() });
	});
	protected readonly dirty = computed(() => Object.keys(this.change()).length > 0);

	private readonly formElement = viewChild<ElementRef<HTMLFormElement>>('formElement');

	private adopt(value: Me): void {
		this.base.set(value);
		this.form.set(formOf(value));
		if (isProfileLanguage(value.language)) {
			this.language.set(value.language);
			setUserLocale(value.language);
		}
	}

	constructor() {
		// What is loaded already fills the form before the first paint.
		untracked(() => {
			const loaded = me().value;
			if (loaded !== null) this.adopt(loaded);
		});
		// Fresh values from Bridge fill the form, unless the person is mid-edit.
		effect(() => {
			const value = me().value;
			if (value !== null) untracked(() => !this.dirty() && !this.saving() && this.adopt(value));
		});
	}

	protected setForm(key: 'firstName' | 'lastName' | 'phoneNumber' | 'language', value: string): void {
		this.form.update((form) => ({ ...form, [key]: value }));
	}

	protected setField(label: string, value: string): void {
		this.form.update((form) => ({ ...form, fields: { ...form.fields, [label]: value } }));
	}

	/** An own field's value in the form, '' for none. */
	protected valueOf(label: string): string {
		return this.form().fields[label] ?? '';
	}

	protected fieldId(label: string): string {
		return `bridge-profile-field-${label.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
	}

	protected forget(label: string): void {
		const problems = this.problems();
		if (label in problems) {
			const { [label]: _gone, ...rest } = problems;
			this.problems.set(rest);
		}
	}

	/** An own field's label as the app's developer typed it, starting with a capital (TBP-1085): "size" shows as "Size". */
	protected labelOf(field: { label: string; userLabel?: string }): string {
		const label = (field.userLabel || field.label).trim();
		return label.charAt(0).toLocaleUpperCase() + label.slice(1);
	}

	/** Our own check of each editable field before it is sent (TBP-1085), keyed like Bridge's answers: by the field's label. Bridge checks again. */
	private ownProblems(): Record<string, string> {
		const t = this.t();
		const form = this.form();
		const found: Record<string, string> = {};
		for (const field of this.fields()) {
			if (field.editable === false || field.type === 'boolean') continue;
			const value = String(form.fields[field.label] ?? '').trim();
			if (value === '') continue;
			const label = this.labelOf(field);
			if (field.type === 'integer' && !/^-?[0-9]+$/.test(value)) found[field.label] = t('form.wholeNumber', { label });
			else if (field.type === 'number' && !/^-?[0-9]+(\.[0-9]+)?$/.test(value)) found[field.label] = t('form.number', { label });
			else if (field.type === 'email' && !looksLikeEmail(value)) found[field.label] = t('form.emailField', { label });
			else if (field.type === 'phone' && !/^\+?[0-9 ()-]{5,}$/.test(value)) found[field.label] = t('form.phoneField', { label });
		}
		if (this.phone() && form.phoneNumber.trim() !== '' && !/^\+?[0-9 ()-]{5,}$/.test(form.phoneNumber.trim())) found[PHONE_KEY] = t('form.phoneField', { label: t('field.phoneNumber') });
		return found;
	}

	protected readonly refreshMe = (): void => void me.refresh();

	protected async save(): Promise<void> {
		if (!this.dirty() || this.saving()) return;
		const formElement = this.formElement()?.nativeElement ?? null;
		showPressed(formElement);
		const own = this.ownProblems();
		if (Object.keys(own).length > 0) {
			this.problems.set(own);
			this.saved.set(false);
			focusFirstProblem(formElement, Object.fromEntries(Object.entries(own).map(([key, message]) => [key === PHONE_KEY ? 'phoneNumber' : key, message])));
			return;
		}
		this.saving.set(true);
		this.failure.set(null);
		this.problems.set({});
		this.saved.set(false);
		const sent = this.change();
		try {
			const profile = await saveDetails(sent);
			const base = this.base();
			if (base !== null) this.adopt({ ...base, ...profile, workspaces: base.workspaces });
			if ('language' in sent) {
				const chosen = isProfileLanguage(sent.language) ? sent.language : null;
				this.language.set(chosen);
				setUserLocale(chosen);
				this.onLanguageChange()?.(chosen);
			}
			this.saved.set(true);
			this.onSave()?.(profile);
			// `<bridge-profile-name>` and every other reader of `me` see it at once.
			await me.refresh();
		} catch (error) {
			const problems = { ...fieldProblems(error) };
			this.problems.set(problems);
			// Each refused field says why under itself; anything else, above the form.
			if (Object.keys(problems).length === 0) this.failure.set(errorMessage(error, this.t()));
			this.onError()?.(error);
		} finally {
			this.saving.set(false);
		}
	}
}
