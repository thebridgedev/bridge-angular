import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, effect, ElementRef, input, viewChild, type TemplateRef } from '@angular/core';
import { useTranslator } from '@nebulr-group/bridge-angular/internal/core';
import { Alert } from '@nebulr-group/bridge-angular/internal/alert';

/** What an `actions` template of a team dialog gets (`let-a`): whether it is busy, and its confirm and cancel. */
export interface TeamDialogActionsContext {
	readonly $implicit: { readonly loading: boolean; readonly onconfirm?: () => void; readonly oncancel?: () => void };
}

/**
 * A yes-or-no dialog for a team action, such as removing a member. `detail` adds a line under the message (what else
 * goes with it); `error` shows a refusal without closing the dialog.
 */
@Component({
	selector: 'bridge-confirm-dialog',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [Alert, NgTemplateOutlet],
	template: `
		<dialog #dialog [class]="klass()" [attr.style]="styleText()" data-bridge-team-dialog [attr.data-variant]="variant()" (close)="oncancel()?.()">
			<div class="bridge-team-dialog-content">
				@if (titleSnippet()) {
					<ng-container [ngTemplateOutlet]="titleSnippet()!" />
				} @else {
					<h3 class="bridge-team-dialog-title">{{ title() ?? t()('team.confirm.title') }}</h3>
					<p class="bridge-team-dialog-message">{{ message() ?? t()('team.confirm.message') }}</p>
				}

				@if (detail()) {
					<p class="bridge-team-dialog-message" data-bridge-team-dialog-detail>{{ detail() }}</p>
				}

				@if (error()) {
					<div class="bridge-team-dialog-error">
						<bridge-alert variant="error">{{ error() }}</bridge-alert>
					</div>
				}

				@if (actions()) {
					<ng-container [ngTemplateOutlet]="actions()!" [ngTemplateOutletContext]="{ $implicit: { loading: loading(), onconfirm: onconfirm(), oncancel: oncancel() } }" />
				} @else {
					<div class="bridge-team-dialog-actions">
						<button type="button" class="bridge-btn bridge-btn-secondary" (click)="oncancel()?.()" [disabled]="loading()">
							{{ t()('team.cancel') }}
						</button>
						<button
							type="button"
							[class]="'bridge-btn ' + (variant() === 'danger' ? 'bridge-btn-danger' : 'bridge-btn-primary')"
							(click)="onconfirm()?.()"
							[disabled]="loading()"
						>
							{{ loading() ? t()('team.confirm.processing') : (confirmLabel() ?? t()('team.confirm.confirm')) }}
						</button>
					</div>
				}
			</div>
		</dialog>
	`,
})
export class ConfirmDialog {
	readonly open = input(false);
	readonly title = input<string | undefined>(undefined);
	readonly message = input<string | undefined>(undefined);
	readonly detail = input<string | null>(null);
	readonly error = input<string | null>(null);
	readonly confirmLabel = input<string | undefined>(undefined);
	readonly variant = input<'danger' | 'default'>('danger');
	readonly loading = input(false);
	readonly onconfirm = input<(() => void) | undefined>(undefined);
	readonly oncancel = input<(() => void) | undefined>(undefined);
	readonly titleSnippet = input<TemplateRef<unknown> | null | undefined>();
	readonly actions = input<TemplateRef<TeamDialogActionsContext> | null | undefined>();
	/** Classes for the dialog (bridge-svelte's `class`). */
	readonly klass = input<string | undefined>(undefined, { alias: 'class' });
	/** Inline style for the dialog (bridge-svelte's `style`). */
	readonly styleText = input<string | undefined>(undefined, { alias: 'style' });

	// The defaults are in the screen's language: "Confirm", "Are you sure?".
	protected readonly t = useTranslator(() => undefined);

	private readonly dialog = viewChild<ElementRef<HTMLDialogElement>>('dialog');

	constructor() {
		effect(() => {
			const dialog = this.dialog()?.nativeElement;
			if (!dialog) return;
			if (this.open() && !dialog.open) dialog.showModal();
			else if (!this.open() && dialog.open) dialog.close();
		});
	}
}
