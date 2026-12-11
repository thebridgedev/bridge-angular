import { afterNextRender, ChangeDetectionStrategy, Component, input, signal } from '@angular/core';
import { errorMessage, getBridge, useTranslator, type BridgeMessages } from '@nebulr-group/bridge-angular/internal/core';
import { Alert } from '@nebulr-group/bridge-angular/internal/alert';
import { Spinner } from '@nebulr-group/bridge-angular/internal/spinner';
import { toolRows, withoutTool, type ListedSession, type ToolRow } from './connected-tools';

/**
 * The signed-in person's connected devices and tools, for the Security settings: each AI assistant, command-line tool and
 * device (a TV, by its name) signed in to their account, with its name, kind, workspace, when it connected and was last
 * used, and Disconnect, at once with no confirm (TBP-1216: it can no longer renew, its calls are refused, and signing it in
 * again is a new code away). Browser sessions are not listed here. A server that does not say which sessions are tools:
 * the section is not shown. The element is bridge-svelte's `<div class="bridge-connected-tools">`, inside this one.
 */
@Component({
	selector: 'bridge-connected-tools',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [Alert, Spinner],
	template: `
		@if (shown()) {
			<div [class]="'bridge-connected-tools ' + (klass() ?? '')" data-bridge-connected-tools [attr.style]="styleText() ?? null">
				@if (heading() !== null) {<h3>{{ heading() ?? t()('tools.heading') }}</h3>}
				<p class="bridge-passkey-meta">{{ t()('tools.intro') }}</p>
				@if (failure()) {<bridge-alert variant="error">{{ failure() }}</bridge-alert>}
				@if (tools() === null) {
					<bridge-spinner [size]="16" />
				} @else if (tools()!.length === 0) {
					<p data-bridge-connected-tools-empty>{{ t()('tools.empty') }}</p>
				} @else {
					<ul class="bridge-passkey-list">
						@for (tool of tools(); track tool.id) {
							<li [attr.data-bridge-connected-tool]="tool.id" [attr.data-kind]="tool.kind">
								<div>
									<strong>{{ tool.name }}</strong>
									<div class="bridge-passkey-meta">{{ meta(tool) }}</div>
								</div>
								<button type="button" class="bridge-btn bridge-btn-secondary" data-bridge-connected-tool-disconnect (click)="disconnect(tool)" [disabled]="busy()">
									@if (ending() === tool.id) {<bridge-spinner [size]="16" />} {{ t()('tools.disconnect') }}
								</button>
							</li>
						}
					</ul>
				}
			</div>
		}
	`,
})
export class ConnectedTools {
	/** Heading above the list. @default "Connected devices and tools"; `null` for none */
	readonly heading = input<string | null | undefined>(undefined);
	/** Called after a tool was disconnected. */
	readonly onChange = input<((tools: readonly ToolRow[]) => void) | undefined>(undefined);
	readonly onError = input<((error: unknown) => void) | undefined>(undefined);
	readonly messages = input<BridgeMessages | undefined>(undefined);
	/** Classes for the section (bridge-svelte's `class`). */
	readonly klass = input<string | undefined>(undefined, { alias: 'class' });
	/** Inline style for the section (bridge-svelte's `style`). */
	readonly styleText = input<string | undefined>(undefined, { alias: 'style' });

	protected readonly t = useTranslator(() => this.messages());
	protected readonly tools = signal<ToolRow[] | null>(null);
	protected readonly shown = signal(true);
	protected readonly busy = signal(false);
	protected readonly failure = signal<string | null>(null);
	/** The tool being disconnected. */
	protected readonly ending = signal<string | null>(null);

	private date(value: string | null): string {
		return value === null ? '' : new Date(value).toLocaleDateString();
	}

	protected meta(tool: ToolRow): string {
		const t = this.t();
		return [tool.kind === 'assistant' ? t('tools.assistant') : tool.kind === 'device' ? t('tools.device') : t('tools.cli'), tool.workspace, t('tools.connected', { date: this.date(tool.signedInAt) }), tool.lastUsedAt === null ? null : t('tools.lastUsed', { date: this.date(tool.lastUsedAt) })]
			.filter(Boolean)
			.join(' · ');
	}

	constructor() {
		afterNextRender(() => void this.load());
	}

	private async load(): Promise<void> {
		try {
			const rows = toolRows((await getBridge().sessions.list()) as readonly ListedSession[]);
			if (rows === null) this.shown.set(false);
			else this.tools.set(rows);
		} catch (error) {
			this.shown.set(false);
			this.onError()?.(error);
		}
	}

	protected async disconnect(tool: ToolRow): Promise<void> {
		if (this.busy()) return;
		this.busy.set(true);
		this.ending.set(tool.id);
		this.failure.set(null);
		try {
			await getBridge().sessions.end(tool.id);
			const tools = withoutTool(this.tools() ?? [], tool.id);
			this.tools.set(tools);
			this.onChange()?.(tools);
		} catch (error) {
			this.failure.set(errorMessage(error, this.t()));
			this.onError()?.(error);
		} finally {
			this.busy.set(false);
			this.ending.set(null);
		}
	}
}
