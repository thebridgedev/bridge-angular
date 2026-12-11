import { ChangeDetectionStrategy, Component } from '@angular/core';
import { liveStatus } from '@nebulr-group/bridge-angular/internal/core';

const LABELS: Record<string, string> = {
	open: 'Live',
	polling: 'Live (polling)',
	connecting: 'Connecting…',
	closed: 'Live closed',
	off: 'Live off',
};

/**
 * A small badge with the Live connection's status, for development builds: `open` (live), `polling` (no socket;
 * checking every few seconds), `connecting`, `closed` or `off`. The element is bridge-svelte's `<span role="status">`:
 * `class` and `style` put on it stay on it.
 */
@Component({
	selector: 'bridge-live-status-badge',
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: { role: 'status', '[attr.data-bridge-live-status]': 'status()' },
	template: `{{ label() }}`,
})
export class LiveStatusBadge {
	protected readonly status = liveStatus;

	protected label(): string {
		return LABELS[this.status()] ?? this.status();
	}
}
