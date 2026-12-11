import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input, signal, type TemplateRef } from '@angular/core';
import type { WorkspaceChoice } from '@nebulr-group/bridge-auth-core';
import { errorMessage, getBridge, session, useTranslator, workspaces as myWorkspaces, type BridgeMessages } from '@nebulr-group/bridge-angular/internal/core';
import { Alert } from '@nebulr-group/bridge-angular/internal/alert';
import { Spinner } from '@nebulr-group/bridge-angular/internal/spinner';

/** One row of the list. */
export interface WorkspaceRow {
	readonly id: string;
	readonly name: string | null;
	readonly logo: string | null;
	/** A step this SDK cannot do yet, so the row cannot be chosen; `required_connection` goes through the company's login. */
	readonly needs?: string;
	/** The workspace requires its company login: shown with a lock. */
	readonly companyLogin?: boolean;
}

/** What a `workspaceItem` template gets (`let-row`). */
export interface WorkspaceItemContext {
	readonly $implicit: { readonly workspace: WorkspaceRow; readonly isActive: boolean; readonly isLoading: boolean; readonly onSelect: () => void };
}

/**
 * The workspace list, for two moments:
 *
 * - **At sign-in**, when the person belongs to several: pass the step's `workspaces` and `onChoose`. SignInForm,
 *   VerifyEmail and the hand-off page do this for you.
 * - **To switch** while signed in: pass nothing. It lists the person's workspaces and moves the session (every tab
 *   follows) on a click.
 *
 * Each row renders as a button; `workspaceItem` replaces a row. The element is bridge-svelte's
 * `<div data-bridge-workspace-selector>`.
 */
@Component({
	selector: 'bridge-workspace-chooser',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [Alert, Spinner, NgTemplateOutlet],
	host: { 'data-bridge-workspace-selector': '', '[attr.data-loading-list]': 'loadingList()' },
	template: `
		@if (failure()) {
			<bridge-alert variant="error">{{ failure() }}</bridge-alert>
		} @else if (!choosing() && list().error) {
			<bridge-alert variant="error">{{ errorMessage(list().error, t(), 'workspace.error.load') }}</bridge-alert>
		}

		@if (loadingList()) {
			<div data-bridge-workspace-loading><bridge-spinner [size]="24" /></div>
		} @else if (rows().length === 0) {
			<p class="bridge-step-desc" data-bridge-workspace-empty>{{ t()('workspace.empty') }}</p>
		} @else {
			<div data-bridge-workspace-list>
				@for (row of rows(); track row.id) {
					@let isActive = row.id === currentId();
					@let isLoading = busyId() === row.id;
					@if (workspaceItem()) {
						<ng-container [ngTemplateOutlet]="workspaceItem()!" [ngTemplateOutletContext]="{ $implicit: { workspace: row, isActive, isLoading, onSelect: selectFor(row) } }" />
					} @else {
						<button
							type="button"
							data-bridge-workspace-item
							[attr.data-workspace-id]="row.id"
							[attr.data-active]="isActive"
							[attr.data-loading]="isLoading"
							[attr.data-company-login]="row.companyLogin === true"
							[disabled]="busyId() !== null || !choosable(row)"
							[attr.title]="!choosable(row) ? t()('login.error.unsupportedStep') : null"
							(click)="select(row)"
						>
							<span data-bridge-workspace-avatar>
								@if (row.logo) {<img [src]="row.logo" alt="" />} @else {{{ initial(row.name) }}}
							</span>
							<span data-bridge-workspace-info>
								<span data-bridge-workspace-name>{{ row.name ?? row.id }}</span>
								@if (isActive) {<span data-bridge-workspace-user>{{ t()('workspace.current') }}</span>}
								@if (!choosable(row)) {<span data-bridge-workspace-why>{{ t()('login.error.unsupportedStep') }}</span>}
								@if (row.companyLogin === true) {<span data-bridge-workspace-lock [attr.aria-label]="t()('company.requires', { company: row.name ?? '' })">🔒 {{ t()('company.requires', { company: row.name ?? '' }) }}</span>}
							</span>
							@if (isLoading) {<bridge-spinner [size]="18" />}
						</button>
					}
				}
			</div>
		}
	`,
})
export class WorkspaceChooser {
	/** The sign-in step's workspaces. Leave out to switch between the person's own. */
	readonly workspaces = input<readonly WorkspaceChoice[] | undefined>(undefined);
	/** Called with the chosen id at sign-in. Resolve when the step is done. */
	readonly onChoose = input<((workspaceId: string) => Promise<void>) | undefined>(undefined);
	/** Called after a switch. */
	readonly onSwitch = input<((workspaceId: string) => void) | undefined>(undefined);
	readonly workspaceItem = input<TemplateRef<WorkspaceItemContext> | null | undefined>();
	readonly messages = input<BridgeMessages | undefined>(undefined);

	protected readonly t = useTranslator(() => this.messages());
	protected readonly errorMessage = errorMessage;
	protected readonly list = myWorkspaces;
	protected readonly choosing = computed(() => this.workspaces() !== undefined);
	protected readonly rows = computed<readonly WorkspaceRow[]>(() =>
		this.choosing() ? ((this.workspaces() ?? []) as readonly WorkspaceRow[]) : (this.list().value ?? []).map((w) => ({ id: w.id, name: w.name, logo: w.logo })),
	);
	protected readonly loadingList = computed(() => !this.choosing() && this.list().value === null && this.list().error === null);
	protected readonly currentId = computed(() => {
		const s = session();
		return s.status === 'signed-in' && !this.choosing() ? (s.workspace?.id ?? null) : null;
	});

	protected readonly busyId = signal<string | null>(null);
	protected readonly failure = signal<string | null>(null);

	/**
	 * A row a person can choose: one needing nothing, its company's login, which SignInForm starts, a code by email, which
	 * Bridge sends when it is chosen (TBP-998), or a second step, which Bridge asks for (or has set up) when it is chosen
	 * (TBP-1078: such rows were disabled, so a required second step left a list where nothing could be opened).
	 */
	protected choosable(row: WorkspaceRow): boolean {
		return row.needs === undefined || row.needs === 'required_connection' || row.needs === 'email_code' || row.needs === 'second_step';
	}

	protected selectFor(row: WorkspaceRow): () => void {
		return () => void this.select(row);
	}

	protected async select(row: WorkspaceRow): Promise<void> {
		if (this.busyId() !== null || !this.choosable(row)) return;
		this.failure.set(null);
		this.busyId.set(row.id);
		try {
			if (this.choosing()) {
				await this.onChoose()?.(row.id);
			} else {
				if (row.id !== this.currentId()) await getBridge().workspaces.switch(row.id);
				this.onSwitch()?.(row.id);
			}
		} catch (error) {
			this.failure.set(errorMessage(error, this.t(), this.choosing() ? 'workspace.error.select' : 'workspace.error.switch'));
		} finally {
			this.busyId.set(null);
		}
	}

	protected initial(name: string | null): string {
		return (name ?? '?').trim().charAt(0).toUpperCase() || '?';
	}
}
