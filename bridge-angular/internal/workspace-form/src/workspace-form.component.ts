import { ChangeDetectionStrategy, Component, computed, effect, input, signal, untracked } from '@angular/core';
import type { Workspace, WorkspaceUpdate } from '@nebulr-group/bridge-auth-core';
import { canManageTeam, errorMessage, FieldChecks, getBridge, resource, useTranslator, workspace, workspaces } from '@nebulr-group/bridge-angular/internal/core';
import { Alert } from '@nebulr-group/bridge-angular/internal/alert';
import { FieldError } from '@nebulr-group/bridge-angular/internal/field-error';
import { Spinner } from '@nebulr-group/bridge-angular/internal/spinner';
import { assistantsSwitch, emailCodeSwitch } from './workspace-assistants';

/**
 * The workspace's name and logo. Editable for someone who may manage the team (the `teamManage` flag); read-only for
 * everyone else. Bridge decides the change; a refusal shows its message. The workspace's Owner also sees "Allow AI
 * assistants" and "Require sign-in by code" (TBP-998), each saved as soon as it is switched (Bridge refuses anyone
 * else). The element is bridge-svelte's `<div data-bridge-team-workspace>`.
 */
@Component({
	selector: 'bridge-workspace-form',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [Alert, FieldError, Spinner],
	host: { 'data-bridge-team-workspace': '', '[attr.data-readonly]': '!canManage()' },
	template: `
		<h3 class="bridge-team-section-title">{{ t()('team.workspace.heading') }}</h3>

		@if (base() === null) {
			@if (current().error) {
				<div class="bridge-team-alert"><bridge-alert variant="error">{{ errorMessage(current().error, t()) }}</bridge-alert></div>
			} @else {
				<div class="bridge-team-loading">
					<bridge-spinner [size]="32" />
					<span>{{ t()('team.workspace.loading') }}</span>
				</div>
			}
		} @else {
			@if (error()) {
				<div class="bridge-team-alert"><bridge-alert variant="error">{{ error() }}</bridge-alert></div>
			}
			@if (success()) {
				<div class="bridge-team-alert"><bridge-alert variant="success">{{ success() }}</bridge-alert></div>
			}

			@if (base()!.logo) {
				<div class="bridge-team-logo">
					<img [src]="base()!.logo" [alt]="base()!.name ? t()('team.workspace.logoAlt', { name: base()!.name! }) : t()('team.workspace.logoAltNoName')" />
				</div>
			}

			<form class="bridge-team-form" novalidate (submit)="$event.preventDefault(); save($any($event.currentTarget))">
				<div class="bridge-team-form-group">
					<label for="bridge-workspace-name">{{ t()('team.workspace.name') }}</label>
					<input
						id="bridge-workspace-name"
						name="name"
						type="text"
						[value]="name()"
						(input)="name.set($any($event.currentTarget).value)"
						[disabled]="saving() || !canManage()"
						[attr.aria-invalid]="nameProblem() ? 'true' : null"
						[attr.aria-describedby]="nameProblem() ? 'bridge-workspace-name-problem' : null"
					/>
					<bridge-field-error id="bridge-workspace-name-problem" field="name" [message]="nameProblem()" />
				</div>

				<div class="bridge-team-form-group">
					<label for="bridge-workspace-logo">{{ t()('team.workspace.logo') }}</label>
					<input
						id="bridge-workspace-logo"
						name="logo"
						type="url"
						class="bridge-input"
						placeholder="https://"
						[value]="logo()"
						(input)="logo.set($any($event.currentTarget).value)"
						[disabled]="saving() || !canManage()"
						[attr.aria-invalid]="logoProblem() ? 'true' : null"
						[attr.aria-describedby]="logoProblem() ? 'bridge-workspace-logo-problem' : null"
					/>
					<bridge-field-error id="bridge-workspace-logo-problem" field="logo" [message]="logoProblem()" />
				</div>

				@if (assistants() !== null) {
					<div class="bridge-team-form-group" data-bridge-workspace-assistants>
						<label>
							<input
								type="checkbox"
								role="switch"
								[checked]="assistants()"
								[attr.aria-checked]="assistants()"
								[disabled]="saving()"
								(change)="switchAssistants($any($event.currentTarget).checked)"
							/>
							{{ t()('workspace.assistants') }}
						</label>
						<p class="bridge-passkey-meta">{{ t()('workspace.assistantsHelp') }}</p>
					</div>
				}

				@if (emailCode() !== null) {
					<div class="bridge-team-form-group" data-bridge-workspace-email-code>
						<label>
							<input
								type="checkbox"
								role="switch"
								[checked]="emailCode()"
								[attr.aria-checked]="emailCode()"
								[disabled]="saving()"
								(change)="switchEmailCode($any($event.currentTarget).checked)"
							/>
							{{ t()('workspace.emailCode') }}
						</label>
						<p class="bridge-passkey-meta">{{ t()('workspace.emailCodeHelp') }}</p>
					</div>
				}

				@if (canManage()) {
					<div class="bridge-team-form-actions">
						<button type="submit" class="bridge-btn bridge-btn-primary" [disabled]="saving() || !dirty()">
							@if (saving()) {<bridge-spinner [size]="16" /> {{ t()('team.profile.saving') }}} @else {{{ t()('team.saveChanges') }}}
						</button>
					</div>
				}
			</form>
		}
	`,
})
export class WorkspaceForm {
	readonly onError = input<((error: unknown) => void) | undefined>(undefined);

	protected readonly t = useTranslator(() => undefined);
	protected readonly errorMessage = errorMessage;
	protected readonly canManage = canManageTeam();
	protected readonly current = resource((client) => client.team.workspace.get(), ['accounts.workspace_updated']);

	protected readonly base = signal<Workspace | null>(null);
	protected readonly name = signal('');
	protected readonly logo = signal('');
	protected readonly saving = signal(false);
	protected readonly error = signal<string | null>(null);
	protected readonly success = signal<string | null>(null);

	private readonly changed = computed(() => {
		const fields: { name?: string; logo?: string } = {};
		const base = this.base();
		if (base === null) return fields;
		if (this.name().trim() !== (base.name ?? '')) fields.name = this.name().trim();
		if (this.logo().trim() !== (base.logo ?? '')) fields.logo = this.logo().trim();
		return fields;
	});
	protected readonly dirty = computed(() => Object.keys(this.changed()).length > 0);
	// "Allow AI assistants": its value for the Owner, null when not shown.
	protected readonly assistants = computed(() => assistantsSwitch(this.base() as { readonly [field: string]: unknown } | null, workspace()?.role));
	// "Require sign-in by code" (TBP-998): its value for the Owner, null when not shown.
	protected readonly emailCode = computed(() => emailCodeSwitch(this.base() as { readonly [field: string]: unknown } | null, workspace()?.role));

	// TBP-1085: what blocks a field is said under it (never the browser's bubble); Enter shows the same pressed and busy state.
	private readonly checks = new FieldChecks();
	protected readonly nameProblem = computed(() => this.checks.of('name', this.name()));
	protected readonly logoProblem = computed(() => this.checks.of('logo', this.logo()));

	constructor() {
		// Fresh values from Bridge fill the form, unless the person is mid-edit.
		effect(() => {
			const value = this.current().value;
			if (value !== null) untracked(() => !this.dirty() && this.adopt(value));
		});
	}

	private adopt(value: Workspace): void {
		this.base.set(value);
		this.name.set(value.name ?? '');
		this.logo.set(value.logo ?? '');
	}

	protected async switchEmailCode(on: boolean): Promise<void> {
		this.saving.set(true);
		this.error.set(null);
		this.success.set(null);
		try {
			// The workspace field is newer than auth-core's type, which takes it as it is.
			this.base.set(await getBridge().team.workspace.update({ emailCode: on } as WorkspaceUpdate));
		} catch (err) {
			this.error.set(errorMessage(err, this.t()));
			this.onError()?.(err);
		} finally {
			this.saving.set(false);
		}
	}

	protected async switchAssistants(on: boolean): Promise<void> {
		this.saving.set(true);
		this.error.set(null);
		this.success.set(null);
		try {
			// The workspace field is newer than auth-core's type, which takes it as it is.
			this.base.set(await getBridge().team.workspace.update({ assistants: on } as WorkspaceUpdate));
		} catch (err) {
			this.error.set(errorMessage(err, this.t()));
			this.onError()?.(err);
		} finally {
			this.saving.set(false);
		}
	}

	private readonly webAddress = (value: string): boolean => {
		try {
			return ['https:', 'http:'].includes(new URL(value).protocol);
		} catch {
			return false;
		}
	};

	protected async save(form: HTMLFormElement | null = null): Promise<void> {
		if (!this.dirty() || this.saving()) return;
		const t = this.t();
		const name = this.name();
		const logo = this.logo();
		const found = {
			name: name.trim() === '' ? t('team.workspace.nameMissing') : undefined,
			logo: logo.trim() !== '' && !this.webAddress(logo.trim()) ? t('team.workspace.logoInvalid') : undefined,
		};
		if (!this.checks.check(form, found, { name, logo })) return;
		this.saving.set(true);
		this.error.set(null);
		this.success.set(null);
		try {
			this.adopt(await getBridge().team.workspace.update(this.changed()));
			this.success.set(this.t()('team.workspace.saved'));
			void workspaces.refresh();
		} catch (err) {
			this.error.set(errorMessage(err, this.t()));
			this.onError()?.(err);
		} finally {
			this.saving.set(false);
		}
	}
}
