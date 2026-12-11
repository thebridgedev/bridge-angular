import { defineConfig, devices } from '@playwright/test';

// The smoke test of the server-rendered app from the packed package (TBP-1319): Chromium, against the started server.
export default defineConfig({
	testDir: '.',
	testMatch: /\.spec\.ts$/,
	timeout: 60_000,
	expect: { timeout: 10_000 },
	retries: 0,
	reporter: process.env.CI ? [['list'], ['github']] : 'list',
	use: { baseURL: process.env.APP_URL ?? 'http://127.0.0.1:4174', actionTimeout: 10_000, ...devices['Desktop Chrome'] }
});
