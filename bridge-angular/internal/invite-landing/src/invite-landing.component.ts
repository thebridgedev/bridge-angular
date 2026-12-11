import { afterNextRender, ChangeDetectionStrategy, Component, inject, input, signal, type TemplateRef } from '@angular/core';
import { Router } from '@angular/router';
import { isBridgeError, type InvitePreview } from '@nebulr-group/bridge-auth-core';
import { errorMessage, get, getBridge, peekConfig, signedIn, takeEmailLink, useTranslator, user, type BridgeMessageKey, type BridgeMessages } from '@nebulr-group/bridge-angular/internal/core';
import { Alert } from '@nebulr-group/bridge-angular/internal/alert';
import { AuthFormWrapper } from '@nebulr-group/bridge-angular/internal/auth-form-wrapper';
import { SignInForm } from '@nebulr-group/bridge-angular/internal/sign-in-form';
import { SignUpForm } from '@nebulr-group/bridge-angular/internal/sign-up-form';
import { Spinner } from '@nebulr-group/bridge-angular/internal/spinner';

type Closed = Exclude<InvitePreview['state'], 'open'>;
type View = { step: 'loading' } | { step: 'not-offered' } | { step: 'failed'; message: string } | { step: 'closed'; state: Closed } | { step: 'open'; token: string; workspace: string };

const CLOSED_COPY: Record<Closed, BridgeMessageKey> = {
	revoked: 'invite.state.revoked',
	used: 'invite.state.used',
	expired: 'invite.state.expired',
};
const CLOSED_CODES: Record<string, Closed> = { invite_revoked: 'revoked', invite_used: 'used', invite_expired: 'expired' };

/**
 * Where an invite email lands (`#bridge=invite&token=…`). It takes the token from the address, clears it, and shows which
 * workspace the invite is for:
 *
 * - a person with no account signs up from the invite: no email to verify, and they land signed in, in the workspace;
 * - a person with an account signs in, and the invite is accepted at once;
 * - someone signed in already accepts with one button.
 *
 * An invite that no longer works says why: revoked, used or expired. One sent to another address says so, and offers to
 * sign out. An issuer that does not offer invites gets a plain "not offered here yet".
 */
@Component({
	selector: 'bridge-invite-landing',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [Alert, AuthFormWrapper, SignInForm, SignUpForm, Spinner],
	template: `
		@let v = view();
		@if (v.step === 'loading') {
			<bridge-auth-form-wrapper [heading]="null" [class]="klass()" [attr.style]="styleText()" data-bridge-invite="loading">
				<div class="bridge-auth-settling" data-bridge-auth-settling><bridge-spinner [size]="24" /></div>
			</bridge-auth-form-wrapper>
		} @else if (v.step === 'not-offered') {
			<bridge-auth-form-wrapper [heading]="null" [headingSnippet]="headingSnippet()" [class]="klass()" [attr.style]="styleText()" data-bridge-invite="not-offered">
				<bridge-alert variant="info">{{ t()('invite.notOffered') }}</bridge-alert>
			</bridge-auth-form-wrapper>
		} @else if (v.step === 'failed') {
			<bridge-auth-form-wrapper [heading]="null" [headingSnippet]="headingSnippet()" [class]="klass()" [attr.style]="styleText()" data-bridge-invite="failed">
				<bridge-alert variant="error">{{ v.message }}</bridge-alert>
			</bridge-auth-form-wrapper>
		} @else if (v.step === 'closed') {
			<bridge-auth-form-wrapper [heading]="null" [headingSnippet]="headingSnippet()" [class]="klass()" [attr.style]="styleText()" data-bridge-invite="closed" [attr.data-invite-state]="v.state">
				<bridge-alert [variant]="v.state === 'used' ? 'info' : 'error'">{{ t()(closedCopy[v.state]) }}</bridge-alert>
				<div class="bridge-form-footer">
					<a [href]="authBase + '/sign-in'" class="bridge-link">{{ t()('action.backToSignIn') }}</a>
				</div>
			</bridge-auth-form-wrapper>
		} @else if (v.step === 'open' && phase() === 'accept') {
			<bridge-auth-form-wrapper
				[heading]="t()('invite.heading', { workspace: v.workspace })"
				[headingSnippet]="headingSnippet()"
				[description]="v.workspace ? t()('invite.description', { workspace: v.workspace }) : null"
				[class]="klass()"
				[attr.style]="styleText()"
				data-bridge-invite="accept"
				[attr.data-invite-error]="failure()?.code ?? null"
			>
				@if (failure()) {<bridge-alert variant="error">{{ failure()!.message }}</bridge-alert>}
				@if (failure()?.code === 'invite_for_another_address') {
					<button type="button" class="bridge-btn bridge-btn-primary" (click)="signOut()">{{ t()('action.signOut') }}</button>
				} @else if (failure()?.code === 'already_member') {
					<button type="button" class="bridge-btn bridge-btn-primary" (click)="done()">{{ t()('invite.continue') }}</button>
				} @else {
					@if (user()?.email) {<p class="bridge-step-desc" data-bridge-invite-as>{{ t()('invite.signedInAs', { email: user()?.email ?? '' }) }}</p>}
					<button type="button" class="bridge-btn bridge-btn-primary" [disabled]="accepting()" (click)="accept()">
						@if (accepting()) {<bridge-spinner [size]="16" />} @else {{{ t()('invite.accept') }}}
					</button>
				}
			</bridge-auth-form-wrapper>
		} @else if (v.step === 'open') {
			<bridge-auth-form-wrapper
				[heading]="t()('invite.heading', { workspace: v.workspace })"
				[headingSnippet]="headingSnippet()"
				[description]="mode() === 'sign-up' ? t()('invite.signUpToAccept') : t()('invite.signInToAccept')"
				[class]="klass()"
				[attr.style]="styleText()"
				[attr.data-bridge-invite]="mode()"
			>
				@if (notice()) {<bridge-alert variant="info">{{ notice() }}</bridge-alert>}
				@if (mode() === 'sign-in') {
					<bridge-sign-in-form [heading]="null" [onSignIn]="acceptNow" [messages]="messages()" [footer]="signInFooter" />
					<ng-template #signInFooter>
						<div class="bridge-form-footer">
							{{ t()('login.signupPrompt') }} <button type="button" class="bridge-link" (click)="mode.set('sign-up'); notice.set(null)">{{ t()('login.signupLink') }}</button>
						</div>
					</ng-template>
				} @else {
					<bridge-sign-up-form [heading]="null" [invite]="v.token" [onSignIn]="doneNow" [onError]="signUpFailed" [messages]="messages()" [footer]="signUpFooter" />
					<ng-template #signUpFooter>
						<div class="bridge-form-footer">
							{{ t()('signup.loginPrompt') }} <button type="button" class="bridge-link" (click)="mode.set('sign-in'); notice.set(null)">{{ t()('signup.loginLink') }}</button>
						</div>
					</ng-template>
				}
			</bridge-auth-form-wrapper>
		}
	`,
})
export class InviteLanding {
	/** The invite's token. Default: read from the page's address. */
	readonly token = input<string | undefined>(undefined);
	readonly headingSnippet = input<TemplateRef<unknown> | null | undefined>();
	/** Called once the person is in the workspace. Without it, the page goes to `auth.afterSignIn`. */
	readonly onAccepted = input<(() => void) | undefined>(undefined);
	readonly messages = input<BridgeMessages | undefined>(undefined);
	/** Classes for the form's element (bridge-svelte's `class`). */
	readonly klass = input<string | undefined>(undefined, { alias: 'class' });
	/** Inline style for the form's element (bridge-svelte's `style`). */
	readonly styleText = input<string | undefined>(undefined, { alias: 'style' });

	protected readonly t = useTranslator(() => this.messages());
	private readonly config = peekConfig();
	protected readonly authBase = this.config?.authBase ?? '/auth';
	private readonly router = inject(Router);
	protected readonly user = user;
	protected readonly closedCopy = CLOSED_COPY;

	protected readonly view = signal<View>({ step: 'loading' });
	/** `auth`: the sign-up or sign-in form. `accept`: signed in, accepting or about to. */
	protected readonly phase = signal<'auth' | 'accept'>('auth');
	protected readonly mode = signal<'sign-in' | 'sign-up'>('sign-up');
	protected readonly accepting = signal(false);
	protected readonly failure = signal<{ message: string; code: string | null } | null>(null);
	protected readonly notice = signal<string | null>(null);

	constructor() {
		afterNextRender(() => {
			const found = this.token() ?? takeEmailLink('invite');
			if (found === null) {
				this.view.set({ step: 'failed', message: this.t()('verify.missingLink') });
				return;
			}
			getBridge()
				.invites.preview(found)
				.then((preview) => {
					if (preview.state !== 'open') {
						this.view.set({ step: 'closed', state: preview.state });
						return;
					}
					this.view.set({ step: 'open', token: found, workspace: preview.workspace.name ?? '' });
					this.mode.set(preview.account ? 'sign-in' : 'sign-up');
					this.phase.set(get(signedIn) ? 'accept' : 'auth');
				})
				.catch((error) => {
					this.view.set(isBridgeError(error, 'not-offered') ? { step: 'not-offered' } : { step: 'failed', message: errorMessage(error, this.t(), 'link.error.invalid') });
				});
		});
	}

	protected done(): void {
		const onAccepted = this.onAccepted();
		if (onAccepted) onAccepted();
		else void this.router.navigateByUrl(this.config?.afterSignIn ?? '/');
	}

	protected readonly doneNow = (): void => this.done();

	/** What to say about a refused invite call: the server's code first. */
	private refusal(error: unknown): { message: string; code: string | null } {
		const t = this.t();
		const code = isBridgeError(error) ? error.code : null;
		if (code === 'invite_for_another_address') return { message: t('invite.wrongAddress'), code };
		if (code === 'already_member') return { message: t('invite.alreadyMember'), code };
		if (code === 'account_exists') return { message: t('invite.accountExists'), code };
		return { message: errorMessage(error, t, 'link.error.invalid'), code };
	}

	private closedBy(error: unknown): Closed | null {
		return isBridgeError(error, 'link-invalid') && error.code !== null ? (CLOSED_CODES[error.code] ?? null) : null;
	}

	protected async accept(): Promise<void> {
		const view = this.view();
		if (view.step !== 'open' || this.accepting()) return;
		this.phase.set('accept');
		this.accepting.set(true);
		this.failure.set(null);
		try {
			await getBridge().invites.accept(view.token);
			this.done();
		} catch (error) {
			const closed = this.closedBy(error);
			if (closed !== null) this.view.set({ step: 'closed', state: closed });
			else this.failure.set(this.refusal(error));
		} finally {
			this.accepting.set(false);
		}
	}

	protected readonly acceptNow = (): void => void this.accept();

	protected readonly signUpFailed = (error: unknown): void => {
		const closed = this.closedBy(error);
		if (closed !== null) {
			this.view.set({ step: 'closed', state: closed });
		} else if (isBridgeError(error) && error.code === 'account_exists') {
			// The address has an account after all: sign in, and the invite is accepted on the way.
			this.mode.set('sign-in');
			this.notice.set(this.t()('invite.accountExists'));
		}
	};

	protected async signOut(): Promise<void> {
		this.failure.set(null);
		await getBridge().signOut().catch(() => undefined);
		this.phase.set('auth');
		this.mode.set('sign-in');
	}
}
