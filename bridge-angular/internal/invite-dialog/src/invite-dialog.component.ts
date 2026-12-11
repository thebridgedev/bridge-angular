import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, effect, ElementRef, input, signal, untracked, viewChild, type TemplateRef } from '@angular/core';
import type { AssignableRole, Invite } from '@nebulr-group/bridge-auth-core';
import { assignRefusal, errorMessage, fieldValue, FieldChecks, getBridge, looksLikeEmail, useTranslator } from '@nebulr-group/bridge-angular/internal/core';
import { Alert } from '@nebulr-group/bridge-angular/internal/alert';
import { FieldError } from '@nebulr-group/bridge-angular/internal/field-error';
import { RolePicker } from '@nebulr-group/bridge-angular/internal/role-picker';
import { Spinner } from '@nebulr-group/bridge-angular/internal/spinner';
import type { TeamDialogActionsContext } from '@nebulr-group/bridge-angular/internal/confirm-dialog';

/**
 * Invites one person by email, with a role the inviter may give: every role is listed, those they may not assign
 * greyed with Bridge's reason. Inviting an address that already has an invite sends a new one; the old link stops
 * working. Bridge enforces any limit; a refusal shows its message here.
 */
@Component({
	selector: 'bridge-invite-dialog',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [Alert, FieldError, RolePicker, Spinner, NgTemplateOutlet],
	template: `
		<dialog #dialog [class]="klass()" [attr.style]="styleText()" data-bridge-team-dialog (close)="onclose()?.()">
			<div class="bridge-team-dialog-content">
				@if (titleSnippet()) {
					<ng-container [ngTemplateOutlet]="titleSnippet()!" />
				} @else {
					<h3 class="bridge-team-dialog-title">{{ t()('team.invite.heading') }}</h3>
					<p class="bridge-team-dialog-subtitle">{{ t()('team.invite.subtitle') }}</p>
				}

				@if (error()) {
					<div class="bridge-team-dialog-error">
						<bridge-alert variant="error">{{ error() }}</bridge-alert>
					</div>
				} @else if (refused()) {
					<div class="bridge-team-dialog-error">
						<bridge-alert variant="error" data-bridge-assign-refused><span class="bridge-team-refusal-heading">{{ refused()!.heading }}</span>{{ refused()!.reason }}</bridge-alert>
					</div>
				}

				<form #form novalidate (submit)="$event.preventDefault(); submit()">
					<div class="bridge-team-form-group">
						<label for="bridge-add-emails">{{ t()('team.invite.email') }}</label>
						<input
							id="bridge-add-emails"
							name="email"
							type="email"
							autocomplete="off"
							placeholder="name@example.com"
							[value]="email()"
							(input)="email.set($any($event.currentTarget).value)"
							[disabled]="loading()"
							[attr.aria-invalid]="emailProblem() ? 'true' : null"
							[attr.aria-describedby]="emailProblem() ? 'bridge-add-emails-problem' : null"
						/>
						<bridge-field-error id="bridge-add-emails-problem" field="email" [message]="emailProblem()" />
					</div>

					@if (roles().length > 0) {
						<div class="bridge-team-form-group">
							<span class="bridge-team-label" id="bridge-invite-role-label">{{ t()('team.role') }}</span>
							<bridge-role-picker [id]="'bridge-invite-role'" labelledby="bridge-invite-role-label" [roles]="options()" [(value)]="role" [disabled]="loading()" />
						</div>
					}
				</form>

				@if (actions()) {
					<ng-container [ngTemplateOutlet]="actions()!" [ngTemplateOutletContext]="{ $implicit: { loading: loading(), onconfirm: submitFn, oncancel: onclose() } }" />
				} @else {
					<div class="bridge-team-dialog-actions">
						<button type="button" class="bridge-btn bridge-btn-secondary" (click)="onclose()?.()" [disabled]="loading()">
							{{ t()('team.cancel') }}
						</button>
						<button type="button" class="bridge-btn bridge-btn-primary" (click)="submit()" [disabled]="loading()">
							@if (loading()) {<bridge-spinner [size]="16" /> {{ t()('team.invite.sending') }}} @else {{{ t()('team.invite.send') }}}
						</button>
					</div>
				}
			</div>
		</dialog>
	`,
})
export class InviteDialog {
	readonly open = input(false);
	readonly onclose = input<(() => void) | undefined>(undefined);
	readonly oninvited = input<((invite: Invite) => void) | undefined>(undefined);
	readonly titleSnippet = input<TemplateRef<unknown> | null | undefined>();
	readonly actions = input<TemplateRef<TeamDialogActionsContext> | null | undefined>();
	/** Classes for the dialog (bridge-svelte's `class`). */
	readonly klass = input<string | undefined>(undefined, { alias: 'class' });
	/** Inline style for the dialog (bridge-svelte's `style`). */
	readonly styleText = input<string | undefined>(undefined, { alias: 'style' });

	protected readonly t = useTranslator(() => undefined);

	private readonly dialog = viewChild<ElementRef<HTMLDialogElement>>('dialog');
	private readonly form = viewChild<ElementRef<HTMLFormElement>>('form');
	protected readonly email = signal('');
	protected readonly role = signal('');
	protected readonly roles = signal<AssignableRole[]>([]);
	private readonly defaultRole = signal<string | null>(null);
	protected readonly loading = signal(false);
	protected readonly error = signal<string | null>(null);
	protected readonly refused = signal<{ heading: string; reason: string } | null>(null);

	// With no default role among them, the first entry leaves the role to Bridge: the workspace's join role.
	protected readonly options = computed(() =>
		this.defaultRole() === null ? [{ key: '', name: this.t()('team.invite.defaultRole'), assignable: true, reason: null, reasonWithKeys: null, missing: [] }, ...this.roles()] : this.roles(),
	);

	// TBP-1085: a missing or malformed address is said under the field (never a greyed-out button); Enter shows the same
	// pressed and busy state as a click.
	private readonly checks = new FieldChecks();
	protected readonly emailProblem = computed(() => this.checks.of('email', this.email()));

	protected readonly submitFn = (): void => void this.submit();

	constructor() {
		effect(() => {
			const dialog = this.dialog()?.nativeElement;
			if (!dialog) return;
			if (this.open() && !dialog.open) {
				untracked(() => this.reset());
				dialog.showModal();
			} else if (!this.open() && dialog.open) {
				dialog.close();
			}
		});
	}

	private reset(): void {
		this.email.set('');
		this.role.set('');
		this.roles.set([]);
		this.defaultRole.set(null);
		this.error.set(null);
		this.refused.set(null);
		this.checks.clear();
		void this.loadRoles();
	}

	private async loadRoles(): Promise<void> {
		try {
			// Every role, with whether this person may give it and why not (Bridge's words), and the app's default role.
			const [answered, listed] = await Promise.all([getBridge().team.roles.forAssigning(), getBridge().team.roles.list()]);
			const fallback = listed.find((r) => r.isDefault)?.key ?? null;
			const defaultRole = fallback !== null && answered.some((r) => r.key === fallback && r.assignable) ? fallback : null;
			this.defaultRole.set(defaultRole);
			this.roles.set(answered);
			this.role.set(defaultRole ?? '');
		} catch (err) {
			this.error.set(errorMessage(err, this.t()));
		}
	}

	protected async submit(): Promise<void> {
		if (this.loading()) return;
		const formEl = this.form()?.nativeElement;
		this.email.set(fieldValue(formEl, 'email') ?? this.email());
		const email = this.email();
		const address = email.trim();
		const t = this.t();
		const problem = address === '' ? t('form.emailMissing') : !looksLikeEmail(address) ? t('profile.email.invalid') : undefined;
		this.error.set(null);
		if (!this.checks.check(formEl, { email: problem }, { email })) return;
		this.loading.set(true);
		this.error.set(null);
		this.refused.set(null);
		const role = this.role();
		try {
			const invite = await getBridge().team.invites.create(role ? { email: address, role } : { email: address });
			this.oninvited()?.(invite);
			this.onclose()?.();
		} catch (err) {
			const refused = assignRefusal(err);
			this.refused.set(refused);
			this.error.set(refused === null ? errorMessage(err, this.t()) : null);
		} finally {
			this.loading.set(false);
		}
	}
}
