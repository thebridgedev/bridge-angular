import { afterNextRender, ChangeDetectionStrategy, Component, input, signal, type TemplateRef } from '@angular/core';
import { isBridgeError } from '@nebulr-group/bridge-auth-core';
import { errorMessage, getBridge, me, peekConfig, takeEmailLink, useTranslator, type BridgeMessages } from '@nebulr-group/bridge-angular/internal/core';
import { Alert } from '@nebulr-group/bridge-angular/internal/alert';
import { AuthFormWrapper } from '@nebulr-group/bridge-angular/internal/auth-form-wrapper';
import { Spinner } from '@nebulr-group/bridge-angular/internal/spinner';

type State = { step: 'ready' } | { step: 'working' } | { step: 'next' } | { step: 'done'; email: string } | { step: 'reverted' } | { step: 'failed'; message: string; kind: string | null };

/**
 * Where the email change's links land, on the app's auth pages and Bridge's hosted page:
 *
 * - `email-change` (`#bridge=email-change&token=…`): the link in the current inbox, then the one in the new inbox. One
 *   button confirms, so a mail scanner that opens links confirms nothing. After the current inbox it says a link is on its
 *   way to the new address, in words that never say whether that address has an account; after the new inbox, that the
 *   change is done.
 * - `email-revert` (`#bridge=email-revert&token=…`): "This wasn't me" in the notice to the old address. It puts the old
 *   address back, signs every device out, and a link to set a new password goes to the old address.
 *
 * Neither needs the person to be signed in. Each link works once.
 */
@Component({
	selector: 'bridge-email-change-landing',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [Alert, AuthFormWrapper, Spinner],
	template: `
		<bridge-auth-form-wrapper
			[heading]="kind() === 'email-revert' ? t()('emailRevert.heading') : t()('emailChange.heading')"
			[headingSnippet]="headingSnippet()"
			[class]="klass()"
			[attr.style]="styleText()"
			[attr.data-bridge-email-link]="kind()"
			[attr.data-bridge-email-link-step]="view().step"
			[attr.data-error-kind]="failedKind()"
		>
			@switch (view().step) {
				@case ('working') {
					<div class="bridge-auth-settling" data-bridge-auth-settling>
						<bridge-spinner [size]="24" />
						<span>{{ t()('emailChange.working') }}</span>
					</div>
				}
				@case ('next') {
					<bridge-alert variant="success" data-bridge-email-link-result>{{ t()('emailChange.next') }}</bridge-alert>
				}
				@case ('done') {
					<bridge-alert variant="success" data-bridge-email-link-result>{{ t()('emailChange.done', { email: doneEmail() }) }}</bridge-alert>
				}
				@case ('reverted') {
					<bridge-alert variant="success" data-bridge-email-link-result>{{ t()('emailRevert.done') }}</bridge-alert>
				}
				@case ('failed') {
					<bridge-alert variant="error">{{ failedMessage() }}</bridge-alert>
				}
				@default {
					<p>{{ kind() === 'email-revert' ? t()('emailRevert.prompt') : t()('emailChange.prompt') }}</p>
					<button type="button" class="bridge-btn bridge-btn-primary" data-bridge-email-link-confirm (click)="confirm()">
						{{ kind() === 'email-revert' ? t()('emailRevert.confirm') : t()('emailChange.confirm') }}
					</button>
				}
			}
			<div class="bridge-form-footer">
				<a [href]="authBase + '/sign-in'" class="bridge-link">{{ t()('action.backToSignIn') }}</a>
			</div>
		</bridge-auth-form-wrapper>
	`,
})
export class EmailChangeLanding {
	/** Which link: the confirmation, or "This wasn't me". */
	readonly kind = input.required<'email-change' | 'email-revert'>();
	/** The link's token. Default: read from the page's address. */
	readonly token = input<string | undefined>(undefined);
	readonly headingSnippet = input<TemplateRef<unknown> | null | undefined>();
	/** Called once the link did its work. */
	readonly onDone = input<((result: { readonly kind: 'email-change' | 'email-revert'; readonly email?: string; readonly next?: string }) => void) | undefined>(undefined);
	readonly onError = input<((error: unknown) => void) | undefined>(undefined);
	readonly messages = input<BridgeMessages | undefined>(undefined);
	/** Classes for the form's element (bridge-svelte's `class`). */
	readonly klass = input<string | undefined>(undefined, { alias: 'class' });
	/** Inline style for the form's element (bridge-svelte's `style`). */
	readonly styleText = input<string | undefined>(undefined, { alias: 'style' });

	protected readonly t = useTranslator(() => this.messages());
	protected readonly authBase = peekConfig()?.authBase ?? '/auth';
	protected readonly view = signal<State>({ step: 'ready' });
	private found: string | null = null;

	protected doneEmail(): string {
		const view = this.view();
		return view.step === 'done' ? view.email : '';
	}
	protected failedMessage(): string {
		const view = this.view();
		return view.step === 'failed' ? view.message : '';
	}
	protected failedKind(): string | null {
		const view = this.view();
		return view.step === 'failed' ? view.kind : null;
	}

	constructor() {
		afterNextRender(() => {
			this.found = this.token() ?? takeEmailLink(this.kind());
			if (this.found === null) this.view.set({ step: 'failed', message: this.t()('verify.missingLink'), kind: null });
		});
	}

	protected async confirm(): Promise<void> {
		const found = this.found;
		const kind = this.kind();
		if (found === null || this.view().step === 'working') return;
		this.view.set({ step: 'working' });
		try {
			if (kind === 'email-revert') {
				const answer = await getBridge().emailChange.revert(found);
				this.view.set({ step: 'reverted' });
				// Every device is signed out, this one too.
				if (getBridge().session.get().status === 'signed-in') await getBridge().signOut().catch(() => undefined);
				this.onDone()?.({ kind, next: answer.next });
				return;
			}
			const answer = await getBridge().emailChange.confirm(found);
			if (answer.done) {
				this.view.set({ step: 'done', email: answer.email });
				if (getBridge().session.get().status === 'signed-in') void me.refresh();
				this.onDone()?.({ kind, email: answer.email });
			} else {
				this.view.set({ step: 'next' });
				this.onDone()?.({ kind, next: answer.next });
			}
		} catch (error) {
			this.view.set({ step: 'failed', message: errorMessage(error, this.t(), 'link.error.invalid'), kind: isBridgeError(error) ? error.kind : null });
			this.onError()?.(error);
		}
	}
}
