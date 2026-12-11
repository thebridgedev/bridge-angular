import { afterNextRender, ChangeDetectionStrategy, Component, inject, input, signal, type TemplateRef } from '@angular/core';
import { Router } from '@angular/router';
import { isBridgeError, type SignInStep, type WorkspaceChoice } from '@nebulr-group/bridge-auth-core';
import { bounded, errorMessage, getBridge, handOff, heldReturn, leave, peekConfig, previewLink, takeEmailLink, useTranslator, type BridgeMessages } from '@nebulr-group/bridge-angular/internal/core';
import { Alert } from '@nebulr-group/bridge-angular/internal/alert';
import { AuthFormWrapper } from '@nebulr-group/bridge-angular/internal/auth-form-wrapper';
import { LinkConfirm } from '@nebulr-group/bridge-angular/internal/link-confirm';
import { LinkGone } from '@nebulr-group/bridge-angular/internal/link-gone';
import { PasskeyOffer } from '@nebulr-group/bridge-angular/internal/passkey-offer';
import { ReturnContinue } from '@nebulr-group/bridge-angular/internal/return-continue';
import { SecondStepForm } from '@nebulr-group/bridge-angular/internal/second-step-form';
import { Spinner } from '@nebulr-group/bridge-angular/internal/spinner';
import { WorkspaceChooser } from '@nebulr-group/bridge-angular/internal/workspace-chooser';

type SecondStep = Extract<SignInStep, { next: 'second_step' } | { next: 'second_step_setup' }>;
type State =
	| { step: 'checking' }
	| { step: 'confirm'; token: string }
	| { step: 'gone'; state: 'used' | 'expired' }
	| { step: 'working' }
	| { step: 'signed-in'; to: string }
	| { step: 'rechecked' }
	| { step: 'return'; url: string }
	| { step: 'workspace'; workspaces: readonly WorkspaceChoice[]; choose: (id: string) => Promise<SignInStep> }
	| { step: 'second'; second: SecondStep }
	| { step: 'failed'; message: string; kind: string | null }
	| { step: 'offer' };

/**
 * Signs in from a sign-in link (a magic link), on the device that asked for it. Opened on another device it says so, and
 * the link still works on the right one. The link works once: opened again, it says the link is no longer valid.
 * A link sent to confirm it is you (`bridge.recheck.email`) signs nobody in: it renews the session the page that asked is
 * waiting in, and this page says to close the tab and go back.
 * With `storage: 'memory'` the verifier waited in localStorage, which every tab of the origin shares, so the tab the link
 * opens in signs in itself and holds the session in its own memory.
 */
@Component({
	selector: 'bridge-magic-link-landing',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [Alert, AuthFormWrapper, LinkConfirm, LinkGone, PasskeyOffer, ReturnContinue, SecondStepForm, Spinner, WorkspaceChooser],
	template: `
		@let v = view();
		@if (v.step === 'offer') {
			<bridge-passkey-offer [onDone]="goOnNow" [messages]="messages()" [class]="klass()" [style]="styleText()" />
		} @else if (v.step === 'checking') {
			<bridge-auth-form-wrapper [heading]="null" [class]="klass()" [attr.style]="styleText()" data-bridge-magic-link="checking">
				<div class="bridge-auth-settling" data-bridge-auth-settling>
					<bridge-spinner [size]="24" />
					<span>{{ t()('link.checking') }}</span>
				</div>
			</bridge-auth-form-wrapper>
		} @else if (v.step === 'confirm') {
			<bridge-link-confirm [heading]="t()('login.heading')" [headingSnippet]="headingSnippet()" [label]="t()('login.submit')" [onconfirm]="confirm" [messages]="messages()" [class]="klass()" [style]="styleText()" data-bridge-magic-link="confirm" />
		} @else if (v.step === 'gone') {
			<bridge-link-gone [heading]="t()('login.heading')" [headingSnippet]="headingSnippet()" [state]="v.state" [href]="authBase + '/sign-in'" [messages]="messages()" [class]="klass()" [style]="styleText()" [attr.data-bridge-magic-link]="v.state" />
		} @else if (v.step === 'working') {
			<bridge-auth-form-wrapper [heading]="null" [class]="klass()" [attr.style]="styleText()" data-bridge-magic-link="working">
				<div class="bridge-auth-settling" data-bridge-auth-settling>
					<bridge-spinner [size]="24" />
					<span>{{ t()('magicLink.finishing') }}</span>
				</div>
			</bridge-auth-form-wrapper>
		} @else if (v.step === 'return') {
			<bridge-return-continue [url]="v.url" [headingSnippet]="headingSnippet()" [messages]="messages()" [class]="klass()" [style]="styleText()" />
		} @else if (v.step === 'rechecked') {
			<bridge-auth-form-wrapper [heading]="t()('recheck.heading')" [headingSnippet]="headingSnippet()" [class]="klass()" [attr.style]="styleText()" data-bridge-magic-link="rechecked">
				<bridge-alert variant="success">{{ t()('recheck.confirmed') }}</bridge-alert>
			</bridge-auth-form-wrapper>
		} @else if (v.step === 'signed-in') {
			<bridge-auth-form-wrapper [heading]="t()('login.heading')" [headingSnippet]="headingSnippet()" [class]="klass()" [attr.style]="styleText()" data-bridge-magic-link="signed-in">
				<div class="bridge-form-footer">
					<a [href]="v.to" class="bridge-link">{{ t()('invite.continue') }}</a>
				</div>
			</bridge-auth-form-wrapper>
		} @else if (v.step === 'second') {
			<bridge-second-step-form [step]="v.second" [onStep]="onStep" [class]="klass()" [style]="styleText()" [messages]="messages()" />
		} @else if (v.step === 'workspace') {
			<bridge-auth-form-wrapper [heading]="t()('workspace.chooseHeading')" [headingSnippet]="headingSnippet()" [class]="klass()" [attr.style]="styleText()" data-bridge-magic-link="workspace">
				<bridge-workspace-chooser [workspaces]="v.workspaces" [onChoose]="choose" [messages]="messages()" />
			</bridge-auth-form-wrapper>
		} @else {
			<bridge-auth-form-wrapper [heading]="t()('login.heading')" [headingSnippet]="headingSnippet()" [class]="klass()" [attr.style]="styleText()" data-bridge-magic-link="failed" [attr.data-error-kind]="v.step === 'failed' ? v.kind : null">
				@if (v.step === 'failed') {<bridge-alert variant="error">{{ v.message }}</bridge-alert>}
				<div class="bridge-form-footer">
					<a [href]="authBase + '/sign-in'" class="bridge-link">{{ t()('action.backToSignIn') }}</a>
				</div>
			</bridge-auth-form-wrapper>
		}
	`,
})
export class MagicLinkLanding {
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

	protected readonly view = signal<State>({ step: 'checking' });

	/** Signed in by the link: a passkey is offered first when Bridge says so (TBP-536), then on. */
	private async finish(): Promise<void> {
		this.view.set({ step: 'offer' });
	}

	private async goOn(): Promise<void> {
		const onSignIn = this.onSignIn();
		if (onSignIn) {
			onSignIn();
			return;
		}
		// Signing in runs the route guard again, and that newer navigation can cancel this one: go again, then offer a link.
		const to = this.config?.afterSignIn ?? '/';
		const here = location.pathname;
		if (!(await leave(() => this.router.navigateByUrl(to), () => location.pathname !== here))) this.view.set({ step: 'signed-in', to });
	}

	protected readonly goOnNow = (): void => void this.goOn();

	private fail(error: unknown): void {
		const t = this.t();
		const kind = isBridgeError(error) ? error.kind : null;
		this.view.set({ step: 'failed', message: kind === 'wrong-device' ? t('magicLink.wrongDevice') : errorMessage(error, t, 'link.error.invalid'), kind });
		this.onError()?.(error);
	}

	private async follow(step: SignInStep): Promise<void> {
		const held = heldReturn(step);
		if (held !== null) this.view.set({ step: 'return', url: held });
		else if (step.done && step.rechecked === true) this.view.set({ step: 'rechecked' });
		else if (handOff(step)) this.view.set({ step: 'working' });
		else if (step.done) await this.finish();
		else if (step.next === 'workspace') this.view.set({ step: 'workspace', workspaces: step.workspaces, choose: step.choose });
		// A link never answers verify_email (only a social sign-up with an unconfirmed address does, on the sign-in form).
		else if (step.next !== 'verify_email') this.view.set({ step: 'second', second: step });
	}

	protected readonly onStep = (next: SignInStep): void => void this.follow(next);

	constructor() {
		afterNextRender(() => {
			const found = this.token() ?? takeEmailLink('magic-link');
			if (found === null) {
				this.view.set({ step: 'failed', message: this.t()('verify.missingLink'), kind: null });
				return;
			}
			// One button first: nothing is used up until it is pressed, so a mail scanner that opens the link spoils nothing.
			void previewLink(found).then((state) => {
				this.view.set(state === 'open' ? { step: 'confirm', token: found } : { step: 'gone', state });
			});
		});
	}

	protected readonly confirm = (): void => {
		const view = this.view();
		if (view.step !== 'confirm') return;
		const found = view.token;
		this.view.set({ step: 'working' });
		bounded(getBridge().magicLink.finish(found))
			.then((step) => this.follow(step))
			.catch((error) => this.fail(error));
	};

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
