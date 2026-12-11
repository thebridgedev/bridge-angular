import { afterNextRender, ChangeDetectionStrategy, Component, inject, input, signal, type TemplateRef } from '@angular/core';
import { Router } from '@angular/router';
import { isBridgeError, type SignInStep, type WorkspaceChoice } from '@nebulr-group/bridge-auth-core';
import { errorMessage, getBridge, peekConfig, previewLink, takeEmailLink, useTranslator, type BridgeMessages } from '@nebulr-group/bridge-angular/internal/core';
import { Alert } from '@nebulr-group/bridge-angular/internal/alert';
import { AuthFormWrapper } from '@nebulr-group/bridge-angular/internal/auth-form-wrapper';
import { LinkGone } from '@nebulr-group/bridge-angular/internal/link-gone';
import { NoReferrer } from '@nebulr-group/bridge-angular/internal/no-referrer';
import { SecondStepForm } from '@nebulr-group/bridge-angular/internal/second-step-form';
import { Spinner } from '@nebulr-group/bridge-angular/internal/spinner';
import { WorkspaceChooser } from '@nebulr-group/bridge-angular/internal/workspace-chooser';

type SecondStep = Extract<SignInStep, { next: 'second_step' } | { next: 'second_step_setup' }>;
type State =
	| { step: 'ready' }
	| { step: 'gone'; state: 'used' | 'expired' }
	| { step: 'working' }
	| { step: 'unsupported' }
	| { step: 'workspace'; workspaces: readonly WorkspaceChoice[]; choose: (id: string) => Promise<SignInStep> }
	| { step: 'second'; second: SecondStep }
	| { step: 'failed'; message: string; kind: string | null; again: boolean };

/**
 * Sets up a passkey from an emailed link, on the device that asked for it, then signs the person in. The browser's dialog
 * opens only on a click, as Safari asks. Opened on another device it says so, and the link still works on the right one.
 * The link works once.
 */
@Component({
	selector: 'bridge-passkey-setup-landing',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [Alert, AuthFormWrapper, LinkGone, NoReferrer, SecondStepForm, Spinner, WorkspaceChooser],
	template: `
		<bridge-no-referrer />
		@let v = view();
		@if (v.step === 'gone') {
			<bridge-link-gone [heading]="t()('passkey.setupHeading')" [headingSnippet]="headingSnippet()" [state]="v.state" [href]="authBase + '/sign-in'" [messages]="messages()" [class]="klass()" [style]="styleText()" [attr.data-bridge-passkey-setup]="v.state" />
		} @else if (v.step === 'working') {
			<bridge-auth-form-wrapper [heading]="null" [class]="klass()" [attr.style]="styleText()" data-bridge-passkey-setup="working">
				<div class="bridge-auth-settling" data-bridge-auth-settling>
					<bridge-spinner [size]="24" />
					<span>{{ t()('magicLink.finishing') }}</span>
				</div>
			</bridge-auth-form-wrapper>
		} @else if (v.step === 'second') {
			<bridge-second-step-form [step]="v.second" [onStep]="onStep" [class]="klass()" [style]="styleText()" [messages]="messages()" />
		} @else if (v.step === 'workspace') {
			<bridge-auth-form-wrapper [heading]="t()('workspace.chooseHeading')" [headingSnippet]="headingSnippet()" [class]="klass()" [attr.style]="styleText()" data-bridge-passkey-setup="workspace">
				<bridge-workspace-chooser [workspaces]="v.workspaces" [onChoose]="choose" [messages]="messages()" />
			</bridge-auth-form-wrapper>
		} @else {
			<bridge-auth-form-wrapper [heading]="t()('passkey.setupHeading')" [headingSnippet]="headingSnippet()" [class]="klass()" [attr.style]="styleText()" [attr.data-bridge-passkey-setup]="v.step" [attr.data-error-kind]="v.step === 'failed' ? v.kind : null">
				@if (v.step === 'unsupported') {
					<bridge-alert variant="error">{{ t()('passkey.unsupported') }}</bridge-alert>
				} @else if (v.step === 'failed') {
					<bridge-alert variant="error">{{ v.message }}</bridge-alert>
				} @else {
					<p>{{ t()('passkey.setupPrompt') }}</p>
				}
				@if (v.step === 'ready' || (v.step === 'failed' && v.again)) {
					<button type="button" class="bridge-btn bridge-btn-primary" data-bridge-passkey-create (click)="create()">{{ t()('passkey.create') }}</button>
				}
				<div class="bridge-form-footer">
					<a [href]="authBase + '/sign-in'" class="bridge-link">{{ t()('action.backToSignIn') }}</a>
				</div>
			</bridge-auth-form-wrapper>
		}
	`,
})
export class PasskeySetupLanding {
	/** The link's token. Default: read from the page's address. */
	readonly token = input<string | undefined>(undefined);
	readonly headingSnippet = input<TemplateRef<unknown> | null | undefined>();
	/** Called once signed in. Without it, the page goes to `auth.afterSignIn`. */
	readonly onSignIn = input<(() => void) | undefined>(undefined);
	readonly onError = input<((error: unknown) => void) | undefined>(undefined);
	readonly messages = input<BridgeMessages | undefined>(undefined);
	/** Classes for the form's element (bridge-svelte's `class`). */
	readonly klass = input<string | undefined>(undefined, { alias: 'class' });
	/** Inline style for the form's element (bridge-svelte's `style`). */
	readonly styleText = input<string | undefined>(undefined, { alias: 'style' });

	protected readonly t = useTranslator(() => this.messages());
	private readonly config = peekConfig();
	protected readonly authBase = this.config?.authBase ?? '/auth';
	private readonly router = inject(Router);

	protected readonly view = signal<State>({ step: 'ready' });
	private found: string | null = null;

	private async follow(step: SignInStep): Promise<void> {
		if (!step.done) {
			// A passkey sign-in never answers verify_email (only a social sign-up with an unconfirmed address does, on the sign-in form).
			if (step.next === 'verify_email') return;
			this.view.set(step.next === 'workspace' ? { step: 'workspace', workspaces: step.workspaces, choose: step.choose } : { step: 'second', second: step });
			return;
		}
		const onSignIn = this.onSignIn();
		if (onSignIn) onSignIn();
		else await this.router.navigateByUrl(this.config?.afterSignIn ?? '/');
	}

	protected readonly onStep = (next: SignInStep): void => void this.follow(next);

	private fail(error: unknown): void {
		const t = this.t();
		const kind = isBridgeError(error) ? error.kind : null;
		const message = kind === 'wrong-device' ? t('magicLink.wrongDevice') : kind === 'cancelled' ? t('passkey.cancelled') : errorMessage(error, t, 'link.error.invalid');
		// A closed dialog leaves the link unused: the person may try again.
		this.view.set({ step: 'failed', message, kind, again: kind === 'cancelled' });
		this.onError()?.(error);
	}

	constructor() {
		afterNextRender(() => void this.mount());
	}

	private async mount(): Promise<void> {
		const found = this.token() ?? takeEmailLink('passkey-setup');
		this.found = found;
		if (found === null) this.view.set({ step: 'failed', message: this.t()('verify.missingLink'), kind: null, again: false });
		else if (!(await getBridge().passkeys.supported())) this.view.set({ step: 'unsupported' });
		else {
			// The page's one button is the only thing that uses the link: looking at it first spends nothing.
			const state = await previewLink(found);
			if (state !== 'open') this.view.set({ step: 'gone', state });
		}
	}

	protected async create(): Promise<void> {
		if (this.found === null) return;
		const found = this.found;
		this.view.set({ step: 'working' });
		try {
			await this.follow(await getBridge().passkeys.setupLink.finish(found));
		} catch (error) {
			this.fail(error);
		}
	}

	protected readonly choose = async (id: string): Promise<void> => {
		const view = this.view();
		if (view.step !== 'workspace') return;
		try {
			await this.follow(await view.choose(id));
		} catch (error) {
			this.fail(error);
		}
	};
}
