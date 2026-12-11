import { defineConfig, devices } from '@playwright/test';

/**
 * The server sign-in session in Chromium (TBP-1319): the SSR demo (demos/ssr-session, built from the packed package)
 * against the local session Bridge (e2e/harness/session-bridge.ts). Run it with `bash scripts/session-e2e.sh`, which
 * packs, installs and builds first.
 *
 * Two servers of the same demo: the server allows 10 sign-in starts a minute per address, and every test signs in from
 * this machine. A secret for this machine's test runs only: the stand-in issues throwaway tokens.
 */
const BRIDGE_PORT = Number(process.env.SESSION_BRIDGE_PORT ?? 4401);
const issuer = `http://localhost:${BRIDGE_PORT}/identity-access/apps/app-acme`;
const first = 'http://localhost:3201';
const second = 'http://localhost:3202';
process.env.SESSION_BRIDGE_URL = `http://localhost:${BRIDGE_PORT}`;
process.env.E2E_SESSION_SECOND_URL = second;
const serverEnv = { BRIDGE_ISSUER: issuer, BRIDGE_APP_KEY: 'app-key-1', BRIDGE_SESSION_SECRET: 'local-e2e-session-secret-not-for-production' };

export default defineConfig({
	testDir: 'session',
	timeout: 60_000,
	retries: 0,
	workers: 1,
	reporter: [['list']],
	use: { ...devices['Desktop Chrome'], baseURL: first, trace: 'retain-on-failure' },
	webServer: [
		{
			command: 'bun e2e/harness/session-bridge.ts',
			cwd: '..',
			url: `${issuer}/.well-known/openid-configuration`,
			env: { SESSION_BRIDGE_PORT: String(BRIDGE_PORT), SESSION_APP_URL: first, SESSION_SECOND_APP_URL: second },
			reuseExistingServer: true,
			timeout: 30_000,
		},
		{ command: 'node dist/ssr-session/server/server.mjs', cwd: '../demos/ssr-session', url: first, env: { ...serverEnv, PORT: '3201' }, reuseExistingServer: true, timeout: 60_000 },
		{ command: 'node dist/ssr-session/server/server.mjs', cwd: '../demos/ssr-session', url: second, env: { ...serverEnv, PORT: '3202' }, reuseExistingServer: true, timeout: 60_000 },
	],
});
