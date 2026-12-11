/**
 * bridge-svelte's tests call the root layout's load, `bridgeBootstrap(config)(event)`. Here the same decision is the
 * guard provideBridge() runs on every navigation (`decideNavigation`); this stand-in answers as the load did: it returns
 * `{ bridge }`, or throws `{ status: 307, location }` / `{ status: 403 }`.
 */
import { getBridge, startClient } from '../internal/core/src/client';
import { resolveConfig, type BridgeConfig } from '../internal/core/src/config';
import { decideNavigation } from '../internal/core/src/provide';

export function bridgeBootstrap(config: BridgeConfig = {}) {
	const resolved = resolveConfig(config, undefined);
	return async (event: { readonly url: URL }) => {
		const client = startClient(resolved);
		const hash = (globalThis as { window?: { location?: { hash?: string } } }).window?.location?.hash ?? '';
		const result = await decideNavigation(client, resolved, event.url, hash);
		if (result.type === 'go') throw { status: 307, location: result.to };
		if (result.type === 'forbidden') throw { status: 403 };
		return { bridge: getBridge() };
	};
}
