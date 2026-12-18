/**
 * When the app's "Users sign in" setting and the code disagree (auth-core's `signInMismatch`): one console warning per
 * page load in every mode, and on the sign-in page the developer's message in development. In production a hosted page
 * that is off shows only "Sign-in isn't set up yet." (no hand-over to it can work), and the code's `hosted` while the app
 * signs in on its own pages hands over as before. Nobody is sent anywhere else.
 */
import { isDevMode } from '@angular/core';
import { signInMismatch, type SignInMismatch, type SignInOptions } from '@nebulr-group/bridge-auth-core';
import type { BridgeTranslator } from './i18n.js';
import { pluginEnglish, type PluginMessageKey } from './messages.js';

/** The developer's message for each mismatch. */
export const MISMATCH_MESSAGE: Readonly<Record<SignInMismatch, PluginMessageKey>> = {
	'hosted-page-off': 'login.mismatch.hostedPageOff',
	'code-uses-hosted': 'login.mismatch.codeUsesHosted',
};

/**
 * Whether the app runs in development: Angular's own `isDevMode()` (`ng serve`; false once `enableProdMode` or a
 * production build). Bridge's options carry no app mode to read instead.
 */
export function inDevelopment(): boolean {
	return isDevMode();
}

/** The mismatch for this page's code, or null; null too when the options could not be read. */
export function mismatchOf(options: Pick<SignInOptions, 'signIn' | 'hosted'> | null | undefined, hosted: unknown): SignInMismatch | null {
	return signInMismatch(options, { hosted: Boolean(hosted) });
}

/** What the sign-in page shows: the developer's message in development, otherwise only that sign-in isn't set up yet. */
export function mismatchText(mismatch: SignInMismatch, t: BridgeTranslator, development: boolean = inDevelopment()): string {
	return t(development ? MISMATCH_MESSAGE[mismatch] : 'login.notSetUp');
}

/**
 * Whether a page that would hand over to Bridge's hosted page (`handsOver`) shows the mismatch instead. Case 1
 * (`hosted-page-off`) in every mode: that hand-over cannot work, so people see only "Sign-in isn't set up yet." Case 2
 * (`code-uses-hosted`) only in development: in production the page hands over exactly as before, and the console warning
 * says so. A page that hands over to nothing goes on as before.
 */
export function mismatchBlocks(mismatch: SignInMismatch, handsOver: boolean, development: boolean = inDevelopment()): boolean {
	if (!handsOver) return false;
	return mismatch === 'hosted-page-off' || development;
}

const warned = new Set<SignInMismatch>();

/** One console warning per page load, in every mode, always in English: it is for the developer. */
export function warnMismatch(mismatch: SignInMismatch, warn: (message: string) => void = console.warn): void {
	if (warned.has(mismatch)) return;
	warned.add(mismatch);
	const key = MISMATCH_MESSAGE[mismatch];
	warn(`[bridge] ${pluginEnglish()?.[key] ?? key}`);
}

/** For tests: forget which warnings were given, as a new page load does. */
export function resetMismatchWarnings(): void {
	warned.clear();
}
