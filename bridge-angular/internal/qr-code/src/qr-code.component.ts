import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { encodeQr, qrPath } from '@nebulr-group/bridge-angular/internal/core';

/**
 * A QR code, drawn in the page from `value` (such as an authenticator app's `otpauth://` address): nothing is sent
 * anywhere to be drawn. `label` is what a screen reader hears instead; show the typed key beside it too.
 */
@Component({
	selector: 'bridge-qr-code',
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		<svg class="bridge-qr" [attr.viewBox]="drawn().viewBox" [attr.width]="size()" [attr.height]="size()" role="img" [attr.aria-label]="label()" shape-rendering="crispEdges" data-bridge-qr>
			<rect width="100%" height="100%" fill="#ffffff" />
			<path [attr.d]="drawn().path" fill="#000000" />
		</svg>
	`,
})
export class QrCode {
	readonly value = input.required<string>();
	readonly label = input.required<string>();
	/** The width and height in CSS pixels. @default 192 */
	readonly size = input(192);

	protected readonly drawn = computed(() => qrPath(encodeQr(this.value(), 'M')));
}
