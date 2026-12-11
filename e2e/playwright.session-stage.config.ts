import { defineConfig, devices } from '@playwright/test';

/**
 * The server sign-in session against Bridge's stage (TBP-1319): the SSR demo on :3201 with the "Port demos" app's
 * settings. Not run in CI. Start the demo first (built with DEMO_HOSTED=true for the hosted flow), then:
 *   STAGE_FLOW=embedded|hosted npx playwright test --config e2e/playwright.session-stage.config.ts
 * with DEMO_USER_EMAIL and DEMO_USER_PASSWORD_FILE from the app's settings. Prints no token, code or password.
 */
export default defineConfig({
	testDir: 'session-stage',
	timeout: 120_000,
	retries: 0,
	workers: 1,
	reporter: [['list']],
	use: { ...devices['Desktop Chrome'], baseURL: process.env.APP_URL ?? 'http://localhost:3201', trace: 'off', screenshot: 'off', video: 'off' },
});
