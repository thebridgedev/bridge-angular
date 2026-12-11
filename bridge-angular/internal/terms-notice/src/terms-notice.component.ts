import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { SignInOptions } from '@nebulr-group/bridge-auth-core';
import { safePage, termsParts, useTranslator, type BridgeMessages } from '@nebulr-group/bridge-angular/internal/core';

/**
 * "By continuing you accept [app]'s Terms of Service and Privacy Policy", linked to the app's own pages. Shown by the
 * forms where an account can be made, when the app's sign-in options list `signUpNotice`: the app can switch the line
 * off, and it is not shown while the app has only placeholder pages. A line, not a checkbox. Follows the app's
 * language and the page's link colours.
 */
@Component({
	selector: 'bridge-terms-notice',
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		@if (parts().length > 0) {
			<p class="bridge-terms-notice" data-bridge-terms-notice>@for (part of parts(); track $index) {@if (part.text !== undefined) {<ng-container>{{ part.text }}</ng-container>} @else if (pages()[part.link!] !== null) {<a class="bridge-link" [attr.href]="pages()[part.link!]" target="_blank" rel="noopener noreferrer" [attr.data-bridge-terms-link]="part.link">{{ part.label }}</a>} @else {<ng-container>{{ part.label }}</ng-container>}}</p>
		}
	`,
})
export class TermsNotice {
	/** The sign-in options' `signUpNotice`: the app's two pages. Nothing is shown without it. */
	readonly notice = input<SignInOptions['signUpNotice'] | null | undefined>(undefined);
	/** The app's name, from its profile; the line leaves it out when the app has none. */
	readonly appName = input<string | null | undefined>(undefined);
	readonly messages = input<BridgeMessages | undefined>(undefined);

	protected readonly t = useTranslator(() => this.messages());
	protected readonly parts = computed(() => {
		const notice = this.notice();
		if (notice === undefined || notice === null) return [];
		const t = this.t();
		const appName = this.appName();
		const name = typeof appName === 'string' ? appName.trim() : '';
		// The two links keep their braces here, so the sentence can be split around them.
		const sentence = name === '' ? t('terms.noticeNoApp', { terms: '{terms}', privacy: '{privacy}' }) : t('terms.notice', { app: name, terms: '{terms}', privacy: '{privacy}' });
		return termsParts(sentence, { terms: t('terms.terms'), privacy: t('terms.privacy') }) as ReadonlyArray<{ readonly text?: string; readonly link?: 'terms' | 'privacy'; readonly label?: string }>;
	});
	protected readonly pages = computed<Record<string, string | null>>(() => ({ terms: safePage(this.notice()?.terms), privacy: safePage(this.notice()?.privacy) }));
}
