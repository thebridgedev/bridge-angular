import { afterNextRender, ChangeDetectionStrategy, Component, DestroyRef, effect, ElementRef, inject, input } from '@angular/core';
import { loadTurnstile, type BotAnswer, type TurnstileApi } from '@nebulr-group/bridge-angular/internal/core';

/**
 * The invisible bot check (Cloudflare Turnstile) on a sign-up form of one's own, shown only when the app's sign-in
 * options ask for it (sign-up protection on Block). People pass without doing anything; Cloudflare shows a box only when
 * it must ask. Its answer goes with the sign-up, and Bridge checks it on its servers. Social and company sign-in never
 * get it. The element is bridge-svelte's `<div data-bridge-bot-check>`.
 */
@Component({
	selector: 'bridge-bot-check',
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: { 'data-bridge-bot-check': '' },
	template: '',
})
export class BotCheck {
	readonly siteKey = input.required<string>();
	/** Where the answer goes; the form takes it when it sends the sign-up. */
	readonly answer = input.required<BotAnswer>();
	/** Changed after each sign-up that was sent: an answer works once, so a new one is made. */
	readonly round = input(0);
	/** The widget's language, such as `sv`. @default the browser's */
	readonly language = input<string | undefined>(undefined);

	private api: TurnstileApi | null = null;
	private widget: string | undefined;
	private gone = false;
	private seen = 0;

	constructor() {
		const container = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
		afterNextRender(() => {
			loadTurnstile()
				.then((found) => {
					if (this.gone) return;
					this.api = found;
					const language = this.language();
					this.widget = found.render(container, {
						sitekey: this.siteKey(),
						appearance: 'interaction-only',
						...(language === undefined ? {} : { language }),
						callback: (token: string) => this.answer().set(token),
						'expired-callback': () => {
							this.answer().clear();
							found.reset(this.widget);
						},
						'error-callback': () => this.answer().clear(),
					});
				})
				.catch(() => undefined);
		});
		effect(() => {
			const round = this.round();
			if (round === this.seen) return;
			this.seen = round;
			this.answer().clear();
			if (this.api !== null && this.widget !== undefined) this.api.reset(this.widget);
		});
		inject(DestroyRef).onDestroy(() => {
			this.gone = true;
			if (this.api !== null && this.widget !== undefined) this.api.remove(this.widget);
		});
	}
}
