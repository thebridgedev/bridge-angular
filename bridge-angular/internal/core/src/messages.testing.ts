/** For tests only: every language's copy at once, as bridge-svelte's PLUGIN_LOCALES. Never imported by the package. */
import { MESSAGES as da } from '../../messages-da/src/index';
import { MESSAGES as de } from '../../messages-de/src/index';
import { MESSAGES as en } from '../../messages-en/src/index';
import { MESSAGES as es } from '../../messages-es/src/index';
import { MESSAGES as fi } from '../../messages-fi/src/index';
import { MESSAGES as fr } from '../../messages-fr/src/index';
import { MESSAGES as it } from '../../messages-it/src/index';
import { MESSAGES as nb } from '../../messages-nb/src/index';
import { MESSAGES as nl } from '../../messages-nl/src/index';
import { MESSAGES as pl } from '../../messages-pl/src/index';
import { MESSAGES as pt } from '../../messages-pt/src/index';
import { MESSAGES as sv } from '../../messages-sv/src/index';
import { setPluginCopy, type PluginMessages } from './messages';

export const PLUGIN_LOCALES = { da, de, en, es, fi, fr, it, nb, nl, pl, pt, sv } as unknown as Readonly<Record<string, PluginMessages>>;
export const PLUGIN_EN = en as unknown as PluginMessages;

/** Puts every language in place, as provideBridge's loading would. */
export function loadAllCopy(): void {
	for (const [language, messages] of Object.entries(PLUGIN_LOCALES)) setPluginCopy(language, messages);
}
