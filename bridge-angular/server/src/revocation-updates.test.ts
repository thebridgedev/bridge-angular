// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';

// Angular's server rendering replaces the global `Event` (platform-server's setDomTypes), and Node's WebSocket then
// throws when auth-core's live revocation notices open: bridgeSession polls the list unless the app says otherwise.
const made: Record<string, unknown>[] = [];
vi.mock('@nebulr-group/bridge-auth-core/server', async (original) => {
	const actual = await original<typeof import('@nebulr-group/bridge-auth-core/server')>();
	return { ...actual, createBridgeServer: (options: Record<string, unknown>) => (made.push(options), actual.createBridgeServer(options as never)) };
});

const { bridgeSession } = await import('./index');
const options = { issuer: 'http://localhost:4799/identity-access/apps/app-test', appKey: 'test-key', session: { secret: ['a-test-session-secret-of-at-least-32-chars'] } };

describe('bridgeSession and the revocation list', () => {
	afterEach(() => void made.splice(0));

	it("polls the list by default (auth-core's live notices cannot open beside Angular's server rendering)", () => {
		bridgeSession(options);
		expect(made.at(-1)?.['revocationUpdates']).toBe('polling');
	});

	it("keeps the app's own choice", () => {
		bridgeSession({ ...options, revocationUpdates: 'live' });
		expect(made.at(-1)?.['revocationUpdates']).toBe('live');
	});
});
