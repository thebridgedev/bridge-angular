import { afterNextRender, ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { isBridgeError, type PasskeyInfo } from '@nebulr-group/bridge-auth-core';
import { errorMessage, FieldChecks, getBridge, useTranslator, withRecheck, type BridgeMessages } from '@nebulr-group/bridge-angular/internal/core';
import { Alert } from '@nebulr-group/bridge-angular/internal/alert';
import { Spinner } from '@nebulr-group/bridge-angular/internal/spinner';
import { FieldError } from '@nebulr-group/bridge-angular/internal/field-error';
import { PasswordRemoval } from '@nebulr-group/bridge-angular/internal/password-removal';

/**
 * The signed-in person's passkeys: each one's name, when it was added and last used, whether it syncs to their other
 * devices, and who keeps it (the provider's name and icon, such as iCloud Keychain); adding one from this device, renaming
 * one and removing one. The browser and the person's password manager are told which passkeys are still theirs (the
 * Signal API, where the browser has it), so a removed one is no longer offered. Adding or removing needs a recent
 * sign-in: the "confirm it is you" dialog asks for it, then the change goes on. The last way to sign in cannot be
 * removed. The element is bridge-svelte's `<div class="bridge-passkeys">`: `class` and `style` put on it stay on it.
 */
@Component({
	selector: 'bridge-passkey-manager',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [Alert, Spinner, FieldError, PasswordRemoval],
	host: { class: 'bridge-passkeys', 'data-bridge-passkeys': '' },
	template: `
		@if (heading() !== null) {<h3>{{ heading() ?? t()('passkey.manageHeading') }}</h3>}
		@if (failure()) {<bridge-alert variant="error">{{ failure() }}</bridge-alert>}
		@if (anyUnusable()) {
			<bridge-alert variant="info"><span data-bridge-passkeys-unusable>{{ t()('passkey.unusableNotice') }}</span></bridge-alert>
		}
		@if (passkeys() === null) {
			<bridge-spinner [size]="16" />
		} @else if (passkeys()!.length === 0) {
			<p data-bridge-passkeys-empty>{{ t()('passkey.empty') }}</p>
		} @else {
			<ul class="bridge-passkey-list">
				@for (passkey of passkeys(); track passkey.id) {
					<li [attr.data-bridge-passkey]="passkey.id" [attr.data-unusable]="passkey.usable ? null : 'true'">
						@if (passkey.authenticator?.icon) {<img class="bridge-passkey-icon" [src]="passkey.authenticator!.icon" alt="" width="24" height="24" data-bridge-passkey-icon />}
						<div>
							@if (renaming() === passkey.id) {
								<form novalidate (submit)="$event.preventDefault(); rename(passkey.id, $any($event.currentTarget))" data-bridge-passkey-rename-form>
									<input type="text" name="name" maxlength="64" [attr.aria-label]="t()('passkey.rename')" [value]="newName()" (input)="newName.set($any($event.target).value)" [disabled]="busy()" [attr.aria-invalid]="renameProblem() ? 'true' : null" [attr.aria-describedby]="renameProblem() ? 'bridge-passkey-rename-problem' : null" />
									<button type="submit" class="bridge-btn bridge-btn-primary" data-bridge-passkey-rename-save [disabled]="busy()">@if (busy()) {<bridge-spinner [size]="16" />} {{ t()('passkey.save') }}</button>
								</form>
								<bridge-field-error id="bridge-passkey-rename-problem" field="name" [message]="renameProblem()" />
							} @else {
								<strong>{{ passkey.name }}</strong>
							}
							@if (passkey.authenticator && passkey.authenticator.name !== passkey.name) {<div class="bridge-passkey-meta" data-bridge-passkey-authenticator>{{ passkey.authenticator.name }}</div>}
							@if (!passkey.usable) {<div class="bridge-passkey-meta" data-bridge-passkey-unusable>{{ t()('passkey.unusable') }}</div>}
							<div class="bridge-passkey-meta">{{ t()('passkey.added', { date: date(passkey.createdAt) }) }}@if (passkey.lastUsedAt) { · {{ t()('passkey.lastUsed', { date: date(passkey.lastUsedAt) }) }}}@if (passkey.deviceType === 'multiDevice') { · {{ t()('passkey.synced') }}}</div>
						</div>
						@if (renaming() !== passkey.id) {
							<button type="button" class="bridge-btn bridge-btn-secondary" data-bridge-passkey-rename (click)="startRename(passkey)" [disabled]="busy()">{{ t()('passkey.rename') }}</button>
						}
						<button type="button" class="bridge-btn bridge-btn-secondary" data-bridge-passkey-remove (click)="remove(passkey.id)" [disabled]="busy()">{{ t()('passkey.remove') }}</button>
					</li>
				}
			</ul>
		}
		@if (supported()) {
			<form (submit)="$event.preventDefault(); add()" class="bridge-passkey-add" data-bridge-passkey-add-form>
				<label for="bridge-passkey-name">{{ t()('passkey.nameLabel') }}</label>
				<input id="bridge-passkey-name" type="text" maxlength="64" [attr.placeholder]="t()('passkey.namePlaceholder')" [value]="name()" (input)="name.set($any($event.target).value)" [disabled]="busy()" data-bridge-passkey-name />
				<button type="submit" class="bridge-btn bridge-btn-primary" data-bridge-passkey-add [attr.data-another]="deviceHasOne() ? 'true' : null" [disabled]="busy()">
					@if (busy()) {<bridge-spinner [size]="16" />} {{ deviceHasOne() ? t()('passkey.addAnother') : t()('passkey.add') }}
				</button>
				@if (addFailure()) {
					<bridge-alert [variant]="deviceHasOne() ? 'info' : 'error'" data-bridge-passkey-add-error>{{ addFailure() }}</bridge-alert>
				}
			</form>
		} @else {
			<p>{{ t()('passkey.unsupported') }}</p>
		}
		@if (showPassword() && password() !== null) {
			<div class="bridge-password-row" [attr.data-bridge-password-row]="password()!.set ? 'set' : 'none'">
				<h4>{{ t()('password.rowHeading') }}</h4>
				@if (passwordNotice()) {<bridge-alert variant="success">{{ passwordNotice() }}</bridge-alert>}
				@if (!password()!.set) {
					@if (!passwordNotice()) {<p>{{ t()('password.none') }}</p>}
				} @else {
					<bridge-password-removal [password]="password()!" [messages]="messages()" [locale]="locale()" [onError]="onError()" [onRemoved]="passwordRemoved" />
				}
			</div>
		}
	`,
})
export class PasskeyManager {
	/** Heading above the list. @default "Passkeys"; `null` for none */
	readonly heading = input<string | null | undefined>(undefined);
	/** Called after a passkey was added or removed. */
	readonly onChange = input<((passkeys: readonly PasskeyInfo[]) => void) | undefined>(undefined);
	readonly onError = input<((error: unknown) => void) | undefined>(undefined);
	readonly messages = input<BridgeMessages | undefined>(undefined);
	/** The language to show in. @default the app's */
	readonly locale = input<string | null | undefined>(undefined);
	/**
	 * The person's password row below the passkeys: whether they have one, and removing it where they may. @default true;
	 * false where the page has its own Password section (My profile, TBP-1141).
	 */
	readonly showPassword = input(true);

	protected readonly t = useTranslator(() => this.messages(), () => this.locale());
	protected readonly passkeys = signal<PasskeyInfo[] | null>(null);
	protected readonly supported = signal(false);
	protected readonly name = signal('');
	protected readonly busy = signal(false);
	protected readonly failure = signal<string | null>(null);
	/** Why adding did not work, shown under the Add button with what to do (TBP-1075). */
	protected readonly addFailure = signal<string | null>(null);
	/** This device has a passkey for the person already (Bridge refused another, `passkey_exists`): the button asks for another device. */
	protected readonly deviceHasOne = signal(false);
	/** The passkey being renamed, and the name typed. */
	protected readonly renaming = signal<string | null>(null);
	/** The person's password (TBP-862): whether they have one and may remove it, and the removal asked to be confirmed. */
	protected readonly password = signal<{ set: boolean; removable: boolean; why?: string } | null>(null);
	protected readonly passwordNotice = signal<string | null>(null);
	protected readonly newName = signal('');
	protected readonly anyUnusable = computed(() => this.passkeys()?.some((each) => !each.usable) === true);

	protected date(value: string | null): string {
		return value === null ? '' : new Date(value).toLocaleDateString();
	}

	private fail(error: unknown): void {
		const t = this.t();
		if (isBridgeError(error, 'cancelled')) this.failure.set(t('passkey.cancelled'));
		else if (isBridgeError(error, 'reauthenticate')) this.failure.set(t('passkey.reauthenticate'));
		else if (isBridgeError(error, 'conflict') && error.code === 'last_sign_in_method') this.failure.set(t('passkey.lastMethod'));
		else if (isBridgeError(error, 'conflict') && error.code === 'passkey_exists') this.failure.set(t('passkey.exists'));
		else this.failure.set(errorMessage(error, t));
		this.onError()?.(error);
	}

	private async load(): Promise<void> {
		this.passkeys.set(await getBridge().passkeys.list());
		// An older server has no answer about the password: no row then.
		this.password.set(await getBridge().passkeys.passwordState().catch(() => null));
	}

	protected readonly passwordRemoved = async (): Promise<void> => {
		this.passwordNotice.set(this.t()('password.removed'));
		await this.load().catch((error: unknown) => this.fail(error));
	};

	constructor() {
		afterNextRender(async () => {
			this.supported.set(await getBridge().passkeys.supported());
			await this.load().catch((error: unknown) => this.fail(error));
		});
	}

	protected async add(): Promise<void> {
		if (this.busy()) return;
		this.busy.set(true);
		this.failure.set(null);
		this.addFailure.set(null);
		try {
			const named = this.name().trim() || undefined;
			await withRecheck(() => getBridge().passkeys.add(named));
			this.name.set('');
			await this.load();
			this.onChange()?.(this.passkeys() ?? []);
		} catch (error) {
			// TBP-1075: the refusal is right (one passkey per device), and says what to do instead, next to the button.
			if (isBridgeError(error, 'conflict') && error.code === 'passkey_exists') {
				this.deviceHasOne.set(true);
				this.addFailure.set(this.t()('passkey.addAnotherHint'));
				this.onError()?.(error);
			} else {
				this.fail(error);
				this.addFailure.set(this.failure());
				this.failure.set(null);
			}
		} finally {
			this.busy.set(false);
		}
	}

	// TBP-1085: an empty name is said under the field (never a greyed-out button).
	private readonly renameChecks = new FieldChecks();
	protected readonly renameProblem = computed(() => this.renameChecks.of('name', this.newName()));

	protected startRename(passkey: PasskeyInfo): void {
		this.renaming.set(passkey.id);
		this.newName.set(passkey.name);
	}

	protected async rename(id: string, form: HTMLFormElement | null = null): Promise<void> {
		if (this.busy()) return;
		const newName = this.newName();
		if (!this.renameChecks.check(form, { name: newName.trim() === '' ? this.t()('form.passkeyNameMissing') : undefined }, { name: newName })) return;
		this.busy.set(true);
		this.failure.set(null);
		try {
			await getBridge().passkeys.rename(id, newName.trim());
			this.renaming.set(null);
			await this.load();
			this.onChange()?.(this.passkeys() ?? []);
		} catch (error) {
			this.fail(error);
		} finally {
			this.busy.set(false);
		}
	}

	protected async remove(id: string): Promise<void> {
		if (this.busy()) return;
		this.busy.set(true);
		this.failure.set(null);
		try {
			await withRecheck(() => getBridge().passkeys.remove(id));
			await this.load();
			this.onChange()?.(this.passkeys() ?? []);
		} catch (error) {
			this.fail(error);
		} finally {
			this.busy.set(false);
		}
	}
}
