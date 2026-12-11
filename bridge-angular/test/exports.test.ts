import { describe, expect, it } from 'vitest';
import * as main from '../src/public-api';
import * as auth from '../auth/src/index';
import * as billing from '../billing/src/index';
import * as profile from '../profile/src/index';
import * as team from '../team/src/index';
import { libFile } from './files';
import { TABLE_TYPES, TABLE_VALUES } from './naming-table';

/**
 * TBP-840: the package's public names are the naming table's. bridge-angular has bridge-svelte's names (section 5), less
 * the ones that only make sense in SvelteKit, plus Angular's setup. A name in neither list is a name to add to the table.
 */

/** bridge-svelte names with no Angular counterpart: SvelteKit's load function and its invalidation keys. */
const SVELTEKIT_ONLY = ['bridgeBootstrap', 'SESSION_DEPENDENCY', 'FLAGS_DEPENDENCY'];
/** Angular's own setup (the table's "Setup entry" row: `provideBridge()`). */
const ANGULAR_ONLY = ['provideBridge'];
/** In bridge-svelte's index after the table's alpha.27 list (proposed for the table, see the port's report). */
const NEWER_THAN_TABLE = ['CurrentUsage', 'DeviceSignIn', 'NextInvoice', 'ProfileMenu'];
/** SvelteKit's load types. */
const SVELTEKIT_ONLY_TYPES = ['BridgeLayoutData', 'BridgeLoadEvent'];

/** The main entry and the four area entries (`/auth`, `/profile`, `/billing`, `/team`): together, bridge-svelte's main entry. */
const ENTRIES = { main, auth, billing, profile, team };
const bridge = Object.assign({}, ...Object.values(ENTRIES)) as Record<string, unknown>;
const values = Object.keys(bridge).sort();

describe('the public names are the naming table\'s (TBP-840)', () => {
	it('every value in the table is exported, except SvelteKit\'s own', () => {
		const missing = TABLE_VALUES.filter((name) => !SVELTEKIT_ONLY.includes(name) && !values.includes(name));
		expect(missing).toEqual([]);
	});

	it('every exported value is in the table, or Angular\'s setup', () => {
		const unknown = values.filter((name) => !TABLE_VALUES.includes(name) && !ANGULAR_ONLY.includes(name) && !NEWER_THAN_TABLE.includes(name));
		expect(unknown).toEqual([]);
	});

	it('SvelteKit\'s own names are not exported', () => {
		for (const name of SVELTEKIT_ONLY) expect(values, name).not.toContain(name);
	});

	it('every type in the table is exported by name', () => {
		const source = ['src/setup.ts', 'src/components.ts', 'auth/src/index.ts', 'billing/src/index.ts', 'profile/src/index.ts', 'team/src/index.ts'].map(libFile).join('\n');
		const missing = TABLE_TYPES.filter((name) => !SVELTEKIT_ONLY_TYPES.includes(name) && !new RegExp(`\\b${name}\\b`).test(source));
		expect(missing).toEqual([]);
	});

	it('the 0.9 names of the billing components are the same components as the 1.0 names', () => {
		expect(bridge.BridgeBillingNotice).toBe(bridge.BillingNotice);
		expect(bridge.BridgeQuotaBanner).toBe(bridge.QuotaBanner);
		expect(bridge.BridgeUpgradeDialog).toBe(bridge.UpgradeDialog);
	});

	it('the server entry has the table\'s one name (TBP-1320 rows, TBP-1319): bridgeSession', async () => {
		const server = await import('../server/src/index');
		expect(Object.keys(server).sort()).toEqual(['bridgeSession']);
	});

	it('no name is in two entries', () => {
		const seen = new Map<string, string>();
		for (const [entry, exports] of Object.entries(ENTRIES)) for (const name of Object.keys(exports)) {
			expect(seen.get(name), `${name} in ${entry}`).toBeUndefined();
			seen.set(name, entry);
		}
	});
});
