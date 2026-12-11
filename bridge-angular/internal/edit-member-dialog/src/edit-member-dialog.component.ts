import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, effect, ElementRef, input, signal, untracked, viewChild, type TemplateRef } from '@angular/core';
import type { AssignableRole, Member, MemberActions, MemberUpdate } from '@nebulr-group/bridge-auth-core';
import { assignRefusal, errorMessage, getBridge, rowActions, useTranslator } from '@nebulr-group/bridge-angular/internal/core';
import { Alert } from '@nebulr-group/bridge-angular/internal/alert';
import { RolePicker } from '@nebulr-group/bridge-angular/internal/role-picker';
import type { TeamDialogActionsContext } from '@nebulr-group/bridge-angular/internal/confirm-dialog';

/**
 * Changes a member's role, or turns their access off and on. Every role is listed; those the editor may not assign are
 * greyed with Bridge's reason. Bridge decides; a refusal shows here, with the same words.
 */
@Component({
	selector: 'bridge-edit-member-dialog',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [Alert, RolePicker, NgTemplateOutlet],
	template: `
		<dialog #dialog [class]="klass()" [attr.style]="styleText()" data-bridge-team-dialog (close)="onclose()?.()">
			<div class="bridge-team-dialog-content">
				@if (titleSnippet()) {
					<ng-container [ngTemplateOutlet]="titleSnippet()!" />
				} @else {
					<h3 class="bridge-team-dialog-title">{{ t()('team.edit.heading') }}</h3>
					@if (member()) {
						<p class="bridge-team-dialog-subtitle">{{ member()!.user.email }}</p>
					}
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

				<div class="bridge-team-form-group">
					<span class="bridge-team-label" id="bridge-edit-role-label">{{ t()('team.role') }}</span>
					<bridge-role-picker [id]="'bridge-edit-role'" labelledby="bridge-edit-role-label" [roles]="options()" [(value)]="role" [current]="member()?.role ?? null" [disabled]="loading()" />
				</div>

				<div class="bridge-team-form-group">
					<label class="bridge-team-checkbox-label">
						<input type="checkbox" [checked]="enabled()" (change)="enabled.set($any($event.currentTarget).checked)" [disabled]="loading() || !access().allowed" />
						<span>{{ t()('team.edit.enabled') }}</span>
					</label>
					@if (access().reason) {<span class="bridge-role-picker-reason" data-bridge-action-reason>{{ access().reason }}</span>}
				</div>

				@if (actions()) {
					<ng-container [ngTemplateOutlet]="actions()!" [ngTemplateOutletContext]="{ $implicit: { loading: loading(), onconfirm: submitFn, oncancel: onclose() } }" />
				} @else {
					<div class="bridge-team-dialog-actions">
						<button type="button" class="bridge-btn bridge-btn-secondary" (click)="onclose()?.()" [disabled]="loading()">
							{{ t()('team.cancel') }}
						</button>
						<button type="button" class="bridge-btn bridge-btn-primary" (click)="submit()" [disabled]="loading()">
							{{ loading() ? t()('team.edit.saving') : t()('team.saveChanges') }}
						</button>
					</div>
				}
			</div>
		</dialog>
	`,
})
export class EditMemberDialog {
	readonly open = input(false);
	readonly member = input<Member | null>(null);
	readonly onclose = input<(() => void) | undefined>(undefined);
	readonly onupdated = input<((member: Member) => void) | undefined>(undefined);
	readonly titleSnippet = input<TemplateRef<unknown> | null | undefined>();
	readonly actions = input<TemplateRef<TeamDialogActionsContext> | null | undefined>();
	/** Classes for the dialog (bridge-svelte's `class`). */
	readonly klass = input<string | undefined>(undefined, { alias: 'class' });
	/** Inline style for the dialog (bridge-svelte's `style`). */
	readonly styleText = input<string | undefined>(undefined, { alias: 'style' });

	protected readonly t = useTranslator(() => undefined);

	private readonly dialog = viewChild<ElementRef<HTMLDialogElement>>('dialog');
	protected readonly role = signal('');
	protected readonly enabled = signal(true);
	private readonly roles = signal<AssignableRole[]>([]);
	// Whether the person may turn this member's access off or on: Bridge's answer, as the member list's.
	private readonly memberActions = signal<MemberActions | null>(null);
	protected readonly access = computed(() => rowActions(this.memberActions()).access);
	protected readonly loading = signal(false);
	protected readonly error = signal<string | null>(null);
	protected readonly refused = signal<{ heading: string; reason: string } | null>(null);

	// A member whose access is off reads as disabled or suspended.
	private readonly isOff = (m: Member) => m.status === 'disabled' || m.status === 'suspended';

	// Keep the member's current role listed even when the app no longer has it.
	protected readonly options = computed(() => {
		const current = this.member()?.role;
		const roles = this.roles();
		if (!current || roles.some((r) => r.key === current)) return roles;
		return [{ key: current, name: current, assignable: true, reason: null, reasonWithKeys: null, missing: [] }, ...roles];
	});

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
		const member = this.member();
		this.role.set(member?.role ?? '');
		this.enabled.set(member ? !this.isOff(member) : true);
		this.roles.set([]);
		this.memberActions.set(null);
		this.error.set(null);
		this.refused.set(null);
		void this.loadRoles();
	}

	private async loadRoles(): Promise<void> {
		const member = this.member();
		try {
			// Every role, with whether this person may assign it to this member and why not: Bridge's answer, shown as it is.
			this.roles.set(await getBridge().team.roles.forAssigning(member ? { memberId: member.id } : {}));
		} catch (err) {
			this.error.set(errorMessage(err, this.t()));
		}
		if (!member) return;
		try {
			this.memberActions.set(await getBridge().team.members.actions(member.id));
		} catch {
			// The answer is a courtesy: the switch stays, and Bridge decides on save.
		}
	}

	protected async submit(): Promise<void> {
		const member = this.member();
		if (!member) return;
		const role = this.role();
		const enabled = this.enabled();
		const fields: MemberUpdate = {
			...(role && role !== member.role ? { role } : {}),
			...(enabled === this.isOff(member) ? { enabled } : {}),
		};
		if (Object.keys(fields).length === 0) {
			this.onclose()?.();
			return;
		}
		this.loading.set(true);
		this.error.set(null);
		this.refused.set(null);
		try {
			const updated = await getBridge().team.members.update(member.id, fields);
			this.onupdated()?.(updated);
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
