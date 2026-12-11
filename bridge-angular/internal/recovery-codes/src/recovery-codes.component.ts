import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { recoveryCodesText, type BridgeTranslator } from '@nebulr-group/bridge-angular/internal/core';

/**
 * Recovery codes, shown once: each finishes the second step once when the authenticator app or the phone is not at
 * hand. Copy, download or print them; "Continue" waits for "I've saved these". Bridge keeps only their hashes, so they
 * are never shown again.
 */
@Component({
	selector: 'bridge-recovery-codes',
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		<div class="bridge-recovery" data-bridge-recovery-codes>
			<p class="bridge-step-desc">{{ t()('recovery.intro') }}</p>
			<ul class="bridge-recovery-list" [attr.aria-label]="t()('recovery.heading')">
				@for (code of codes(); track code) {<li><code>{{ code }}</code></li>}
			</ul>
			<div class="bridge-recovery-actions">
				<button type="button" class="bridge-btn bridge-btn-secondary" data-bridge-recovery-copy (click)="copy()">{{ copied() ? t()('recovery.copied') : t()('recovery.copy') }}</button>
				<button type="button" class="bridge-btn bridge-btn-secondary" data-bridge-recovery-download (click)="download()">{{ t()('recovery.download') }}</button>
				<button type="button" class="bridge-btn bridge-btn-secondary" data-bridge-recovery-print (click)="print()">{{ t()('recovery.print') }}</button>
			</div>
			<label class="bridge-check">
				<input type="checkbox" [checked]="saved()" (change)="saved.set($any($event.target).checked)" data-bridge-recovery-saved />
				{{ t()('recovery.saved') }}
			</label>
			<button type="button" class="bridge-btn bridge-btn-primary" data-bridge-recovery-continue [disabled]="!saved()" (click)="onDone()()">{{ doneLabel() ?? t()('secondStep.continue') }}</button>
		</div>
	`,
})
export class RecoveryCodes {
	readonly codes = input.required<readonly string[]>();
	readonly t = input.required<BridgeTranslator>();
	/** Called once the person ticked "I've saved these" and pressed Continue. */
	readonly onDone = input.required<() => void>();
	/** The Continue button's text. @default "Continue" */
	readonly doneLabel = input<string | undefined>(undefined);

	protected readonly saved = signal(false);
	protected readonly copied = signal(false);
	private readonly text = computed(() => recoveryCodesText(this.codes(), this.t()('recovery.fileHeading')));

	protected async copy(): Promise<void> {
		try {
			await navigator.clipboard.writeText(this.text());
			this.copied.set(true);
		} catch {
			this.copied.set(false);
		}
	}

	protected download(): void {
		const url = URL.createObjectURL(new Blob([this.text()], { type: 'text/plain' }));
		const link = document.createElement('a');
		link.href = url;
		link.download = 'recovery-codes.txt';
		link.click();
		setTimeout(() => URL.revokeObjectURL(url), 1000);
	}

	protected print(): void {
		const opened = window.open('', '_blank', 'width=480,height=640');
		if (opened === null) return;
		const pre = opened.document.createElement('pre');
		pre.textContent = this.text();
		pre.style.font = '16px/1.6 monospace';
		opened.document.body.appendChild(pre);
		opened.focus();
		opened.print();
	}
}
