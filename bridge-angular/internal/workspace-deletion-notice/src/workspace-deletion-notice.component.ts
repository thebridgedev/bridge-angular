import { ChangeDetectionStrategy, Component, computed, effect, signal, untracked } from '@angular/core';
import { errorMessage, formatDate, getBridge, screenLanguage, session, showNotice, useTranslator, waitingForDeletion } from '@nebulr-group/bridge-angular/internal/core';
import { Spinner } from '@nebulr-group/bridge-angular/internal/spinner';

/**
 * The notice an Owner sees on every page while their workspace waits to be deleted (TBP-1165, owner 7 Dec 2026): "This
 * workspace is scheduled for deletion on <date>. Restore it to keep it." with a Restore button. Only its Owners can be
 * signed in to a workspace that waits (Bridge refuses everyone else), so the session's standing says when to show it;
 * the date is read from the workspace. Restore brings it back at once: the session is renewed, writes work again, and
 * the notice goes. Rendered by <bridge-bootstrap> unless its `deletionNotice` is false. The billing notice's rail look.
 */
@Component({
	selector: 'bridge-workspace-deletion-notice',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [Spinner],
	template: `
		@if (waiting() !== null) {
			<div class="bridge-deletion-notice" data-bridge-deletion-notice role="alert">
				<div class="bbn-content">
					<strong class="bbn-title" data-bridge-deletion-notice-text>{{ date() === null ? t()('deletion.bannerNoDate') : t()('deletion.banner', { date: date()! }) }}</strong>
					@if (failure()) {<span class="bbn-body" data-bridge-deletion-notice-error>{{ failure() }}</span>}
				</div>
				<button type="button" class="bbn-cta" data-bridge-deletion-restore (click)="restore()" [disabled]="busy()">
					@if (busy()) {<bridge-spinner [size]="16" />} {{ t()('deletion.restore') }}
				</button>
			</div>
		}
	`,
})
export class WorkspaceDeletionNotice {
	protected readonly t = useTranslator(() => undefined);
	/** The workspace the session is for, while it waits to be deleted; null otherwise. */
	protected readonly waiting = computed(() => waitingForDeletion(session()));
	private readonly deleteAt = signal<string | null>(null);
	protected readonly busy = signal(false);
	protected readonly failure = signal<string | null>(null);
	protected readonly date = computed(() => {
		this.t();
		return formatDate(this.deleteAt(), screenLanguage());
	});

	constructor() {
		effect(() => {
			const id = this.waiting();
			untracked(() => {
				this.deleteAt.set(null);
				this.failure.set(null);
				if (id === null) return;
				getBridge()
					.team.workspace.get()
					.then(
						(found) => {
							if (this.waiting() === id) this.deleteAt.set(typeof found.deleteAt === 'string' ? found.deleteAt : null);
						},
						() => undefined,
					);
			});
		});
	}

	protected async restore(): Promise<void> {
		if (this.busy()) return;
		this.busy.set(true);
		this.failure.set(null);
		try {
			await getBridge().team.workspace.restore();
			showNotice(this.t()('deletion.restored'));
		} catch (error) {
			this.failure.set(errorMessage(error, this.t()));
		} finally {
			this.busy.set(false);
		}
	}
}
