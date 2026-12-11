import { afterNextRender, ChangeDetectionStrategy, Component, computed, DestroyRef, inject, input, signal } from '@angular/core';
import { errorMessage, getBridge, useTranslator, type BridgeMessages } from '@nebulr-group/bridge-angular/internal/core';
import { Alert } from '@nebulr-group/bridge-angular/internal/alert';
import { Spinner } from '@nebulr-group/bridge-angular/internal/spinner';
import { approvalRows, withAnswer, type ApprovalRow, type ListedApproval } from './approvals';

/**
 * The signed-in person's approval requests, for the app's own pages: agents acting for them (an AI assistant, the app's
 * command-line tool, or the app itself) ask before a sensitive action, such as sending 230 invoices. Each request names
 * the agent, what it wants to do and the workspace, with Approve and Deny, one tap each; past requests show how they were
 * answered. It looks again every few seconds while a request waits, and when the tab comes back. Bridge decides who may
 * answer: only the person, in their own session of the app, never an assistant's or a tool's.
 *
 * The element is bridge-svelte's `<div class="bridge-approvals" data-bridge-approvals>`.
 */
@Component({
	selector: 'bridge-approvals',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [Alert, Spinner],
	host: { class: 'bridge-approvals', 'data-bridge-approvals': '' },
	template: `
		@if (heading() !== null) {<h3>{{ heading() ?? t()('approvals.heading') }}</h3>}
		<p class="bridge-passkey-meta">{{ t()('approvals.intro') }}</p>
		@if (failure()) {<bridge-alert variant="error">{{ failure() }}</bridge-alert>}
		@if (shown() === null) {
			<bridge-spinner [size]="16" />
		} @else if (shown()!.length === 0) {
			<p data-bridge-approvals-empty>{{ t()('approvals.empty') }}</p>
		} @else {
			<ul class="bridge-passkey-list">
				@for (row of shown(); track row.id) {
					<li [attr.data-bridge-approval]="row.id" [attr.data-status]="row.status" [attr.data-action]="row.action">
						<div>
							<strong data-bridge-approval-agent>{{ t()('approvals.asks', { agent: row.agent }) }}</strong>
							<p data-bridge-approval-message>{{ row.message }}</p>
							<div class="bridge-passkey-meta">
								{{ meta(row) }}
							</div>
							@if (row.status !== 'pending') {
								<div class="bridge-passkey-meta" data-bridge-approval-status>{{ t()(statusKey(row)) }}</div>
							}
						</div>
						@if (row.status === 'pending') {
							<div>
								<button type="button" class="bridge-btn bridge-btn-primary" data-bridge-approval-approve (click)="answer(row, true)" [disabled]="busy() !== null">
									@if (busy() === row.id) {<bridge-spinner [size]="16" />} {{ t()('approvals.approve') }}
								</button>
								<button type="button" class="bridge-btn bridge-btn-secondary" data-bridge-approval-deny (click)="answer(row, false)" [disabled]="busy() !== null">{{ t()('approvals.deny') }}</button>
							</div>
						}
					</li>
				}
			</ul>
		}
	`,
})
export class Approvals {
	/** Heading above the list. Default "Approval requests"; `null` for none. */
	readonly heading = input<string | null | undefined>(undefined);
	/** Show only the waiting requests. */
	readonly pendingOnly = input(false);
	/** How often to look again while a request waits, in ms; 0 never. */
	readonly refreshMs = input(5000);
	/** Called after the person answered one. */
	readonly onAnswer = input<((approval: ApprovalRow) => void) | undefined>(undefined);
	readonly onError = input<((error: unknown) => void) | undefined>(undefined);
	readonly messages = input<BridgeMessages | undefined>(undefined);

	protected readonly t = useTranslator(() => this.messages());
	protected readonly rows = signal<ApprovalRow[] | null>(null);
	protected readonly busy = signal<string | null>(null);
	protected readonly failure = signal<string | null>(null);

	protected readonly shown = computed(() => {
		const rows = this.rows();
		return rows === null ? null : this.pendingOnly() ? rows.filter((each) => each.status === 'pending') : rows;
	});

	private agentKind(row: ApprovalRow): string {
		const t = this.t();
		return row.agentKind === 'assistant' ? t('approvals.agent.assistant') : row.agentKind === 'cli' ? t('approvals.agent.cli') : t('approvals.agent.app');
	}

	protected meta(row: ApprovalRow): string {
		return [this.agentKind(row), row.workspace === null ? null : this.t()('approvals.workspace', { name: row.workspace }), new Date(row.requestedAt).toLocaleString()].filter(Boolean).join(' · ');
	}

	protected statusKey(row: ApprovalRow): `approvals.status.${ApprovalRow['status']}` {
		return `approvals.status.${row.status}`;
	}

	private async load(): Promise<void> {
		try {
			const answer = (await getBridge().approvals.list()) as { approvals: readonly ListedApproval[] };
			this.rows.set(approvalRows(answer.approvals));
		} catch (error) {
			if (this.rows() === null) this.rows.set([]);
			this.onError()?.(error);
		}
	}

	private readonly visible = (): void => {
		if (document.visibilityState === 'visible') void this.load();
	};

	constructor() {
		let timer: ReturnType<typeof setInterval> | null = null;
		afterNextRender(() => {
			void this.load();
			const refreshMs = this.refreshMs();
			if (refreshMs > 0)
				timer = setInterval(() => {
					if (this.rows()?.some((each) => each.status === 'pending') && document.visibilityState === 'visible') void this.load();
				}, refreshMs);
			document.addEventListener('visibilitychange', this.visible);
		});
		inject(DestroyRef).onDestroy(() => {
			if (timer !== null) clearInterval(timer);
			if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', this.visible);
		});
	}

	protected async answer(row: ApprovalRow, approve: boolean): Promise<void> {
		if (this.busy() !== null) return;
		this.busy.set(row.id);
		this.failure.set(null);
		try {
			const answered = (await getBridge().approvals.answer(row.id, approve)) as { approval: ListedApproval };
			const rows = withAnswer(this.rows() ?? [], answered.approval);
			this.rows.set(rows);
			const updated = rows.find((each) => each.id === row.id);
			if (updated !== undefined) this.onAnswer()?.(updated);
		} catch (error) {
			this.failure.set(errorMessage(error, this.t()));
			this.onError()?.(error);
			await this.load();
		} finally {
			this.busy.set(null);
		}
	}
}
