/**
 * The server sign-in session in a real browser (TBP-1319, server session design section 14): the SSR demo
 * (demos/ssr-session: Angular's AngularNodeAppEngine behind bridgeSession(), every page rendered on the server) against
 * the local session Bridge (e2e/harness/session-bridge.ts: auth-core's strict session stand-in, with signed tokens and a
 * signed revocation list). Ported from bridge-svelte's (TBP-1318). Never prints a token or a code: lengths only.
 */
import { createHash } from 'node:crypto';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';

const BRIDGE = process.env.SESSION_BRIDGE_URL ?? 'http://localhost:4401';
const SECOND_APP = process.env.E2E_SESSION_SECOND_URL ?? 'http://localhost:3202';
const PASSWORD = 'correct horse battery';
const ALICE = 'alice@acme.test';
const BOB = 'bob@acme.test';
const H = createHash('sha256').update('app-acme').digest('hex').slice(0, 8);
// On http://localhost the cookies drop the __Host- prefix and Secure (the design's development rule).
const RT = `bridge-rt-${H}`;
const AT = `bridge-at-${H}`;

async function control(path: string, body: unknown = {}): Promise<unknown> {
	const response = await fetch(`${BRIDGE}/__test${path}`, { method: body === null ? 'GET' : 'POST', headers: { 'content-type': 'application/json' }, ...(body === null ? {} : { body: JSON.stringify(body) }) });
	return response.json();
}

test.beforeEach(async () => {
	await control('/reset');
});

/** Counts the sign-in starts the page asks its server for. */
function countStarts(page: Page): { readonly count: () => number; stop(): void } {
	let starts = 0;
	const count = (request: { method(): string; url(): string }) => {
		if (request.method() === 'POST' && new URL(request.url()).pathname === '/auth/start') starts += 1;
	};
	page.on('request', count);
	return { count: () => starts, stop: () => page.off('request', count) };
}

/** Signs in with the app's own forms from a protected page, and lands back on it. */
async function signIn(page: Page, path = '/account', email = ALICE): Promise<void> {
	const starts = countStarts(page);
	await page.goto(path);
	await expect(page).toHaveURL(/\/auth\/sign-in\?redirectUri=/);
	await page.locator('#login-email').fill(email);
	// One view of the sign-in page starts one sign-in on the server (the server allows 10 a minute per address).
	expect(starts.count()).toBe(1);
	starts.stop();
	await page.locator('#login-password').fill(PASSWORD);
	await page.locator('[data-bridge-sign-in-step="credentials"] button[type="submit"]').click();
	await page.waitForURL((url) => url.pathname === path);
}

/** A browser with this one's cookies and JavaScript off: what the server renders on its own. */
async function withoutScript(context: BrowserContext, baseURL: string | undefined) {
	const browser = context.browser();
	if (browser === null) throw new Error('No browser.');
	return browser.newContext({ javaScriptEnabled: false, storageState: await context.storageState(), ...(baseURL === undefined ? {} : { baseURL }) });
}

test.describe('server session: signing in', () => {
	test("1a. embedded (the app's own forms): the first page after sign-in is rendered on the server with the email, with JavaScript off too", async ({ page, context, baseURL }) => {
		const first = page.waitForResponse((response) => new URL(response.url()).pathname === '/account' && response.request().resourceType() === 'document' && response.status() === 200);
		await signIn(page);
		const html = await (await first).text();
		expect(html).toContain(`Signed in as ${ALICE}`);
		// The render's call to the app's own API carried the session's bearer (the interceptor).
		expect(html).toContain(`API: ${ALICE}`);
		// The state went to the browser in TransferState, never a token.
		expect(html).toContain('"bridge-session"');
		expect(html).not.toMatch(/eyJ[\w-]+\.[\w-]+\.[\w-]+/);
		await expect(page.getByTestId('account-email')).toHaveText(`Signed in as ${ALICE}`);
		const noScript = await withoutScript(context, baseURL);
		const plain = await noScript.newPage();
		await plain.goto('/account');
		await expect(plain.getByTestId('account-email')).toHaveText(`Signed in as ${ALICE}`);
		await expect(plain.getByTestId('api')).toHaveText(`API: ${ALICE}`);
		await noScript.close();
	});

	test("1b. Bridge's hosted page, as the app's setting says: one start, back at the server's callback, then the page rendered with the email", async ({ page }) => {
		await control('/place', { location: 'hosted' });
		const starts = countStarts(page);
		await page.goto(`${SECOND_APP}/account`);
		await page.getByTestId('hosted-usr-alice').click();
		await page.waitForURL(`${SECOND_APP}/account`);
		expect(starts.count()).toBe(1);
		await expect(page.getByTestId('account-email')).toHaveText(`Signed in as ${ALICE}`);
	});

	test('a signed-out visitor gets no protected page: the server redirects before it renders', async ({ request }) => {
		const html = await request.get('/account', { maxRedirects: 0, headers: { accept: 'text/html' } });
		expect(html.status()).toBe(302);
		expect(html.headers()['location']).toBe('/auth/sign-in?redirectUri=%2Faccount');
		expect(await html.text()).not.toContain('Signed in as');
		const home = await request.get('/', { headers: { accept: 'text/html' } });
		expect(await home.text()).toContain('Signed out.');
	});

	test('the page takes a 5-minute access token from the server, never stored', async ({ page }) => {
		await signIn(page);
		const answer = await page.evaluate(async () => {
			const response = await fetch('/auth/token', { method: 'POST' });
			const body = (await response.json()) as { access_token?: string; expires_in?: number };
			return { status: response.status, cache: response.headers.get('cache-control'), length: body.access_token?.length ?? 0, expiresIn: body.expires_in ?? 0 };
		});
		expect(answer.status).toBe(200);
		expect(answer.cache).toContain('no-store');
		expect(answer.length).toBeGreaterThan(0);
		expect(answer.expiresIn).toBeGreaterThan(0);
		expect(answer.expiresIn).toBeLessThanOrEqual(300);
	});

	test('11. a sign-in link opened in a second tab finishes the sign-in there', async ({ page, context }) => {
		await page.goto('/account');
		await expect(page).toHaveURL(/\/auth\/sign-in/);
		await expect(page.locator('#login-email')).toBeVisible();
		const { link } = (await control(`/link?email=${encodeURIComponent(ALICE)}`, null)) as { link: string };
		const second = await context.newPage();
		await second.goto(link);
		await second.waitForURL((url) => url.pathname === '/account');
		await expect(second.getByTestId('account-email')).toHaveText(`Signed in as ${ALICE}`);
	});
});

test.describe('server session: the cookies', () => {
	test("7. HttpOnly, SameSite=Lax, host-only, with the app's hash, plain names on localhost; no refresh token in the page's storage", async ({ page, context }) => {
		await signIn(page);
		const cookies = await context.cookies();
		for (const name of [RT, AT]) {
			const cookie = cookies.find((each) => each.name === name);
			expect(cookie, name).toBeDefined();
			expect(cookie).toMatchObject({ httpOnly: true, sameSite: 'Lax', path: '/', domain: 'localhost' });
		}
		expect(await page.evaluate(() => document.cookie)).not.toContain('bridge-');
		const stored = await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }));
		expect(stored).not.toMatch(/refresh/i);
		const refresh = cookies.find((each) => each.name === RT)?.value ?? '';
		expect(stored).not.toContain(refresh.slice(-16));
	});

	test('8. a cross-site write with the cookies is refused', async ({ page, context }) => {
		await signIn(page);
		const foreign = await context.request.post('/api/me', { headers: { origin: 'https://evil.test' } });
		expect(foreign.status()).toBe(403);
		expect(await foreign.json()).toMatchObject({ code: 'cross-site' });
		const own = await page.evaluate(() => fetch('/api/me', { method: 'POST' }).then((response) => response.status));
		expect(own).toBe(200);
	});

	test('9. a navigation cancelled while the server renewed the session: the next request is still signed in (G2)', async ({ page, context }) => {
		await signIn(page);
		await context.clearCookies({ name: AT });
		await page.route('**/account', async (route) => {
			await route.fetch();
			await route.abort();
		});
		await page.goto('/account').catch(() => undefined);
		await page.unroute('**/account');
		await page.goto('/account');
		await expect(page.getByTestId('account-email')).toHaveText(`Signed in as ${ALICE}`);
	});
});

test.describe('server session: ending it', () => {
	test.use({ baseURL: SECOND_APP });

	test("3. sign out in tab A: the session ends at Bridge, and tab B's next navigation renders signed out", async ({ page, context }) => {
		await signIn(page);
		const b = await context.newPage();
		await b.goto('/account');
		await expect(b.getByTestId('account-email')).toHaveText(`Signed in as ${ALICE}`);
		await page.getByTestId('sign-out').click();
		await expect(page).toHaveURL(/\/auth\/sign-in/);
		expect((await context.cookies()).some((cookie) => cookie.name === RT)).toBe(false);
		// This test's session (the stand-in keeps the earlier tests' ones): ended at Bridge.
		const sessions = (await control('/sessions', null)) as { person: string; ended: boolean }[];
		await expect.poll(async () => ((await control('/sessions', null)) as { person: string; ended: boolean }[]).filter((each) => each.person === 'usr-alice').at(-1)?.ended).toBe(true);
		expect(sessions.length).toBeGreaterThan(0);
		await b.goto('/account').catch((error: Error) => {
			if (!error.message.includes('ERR_ABORTED')) throw error;
		});
		await expect(b).toHaveURL(/\/auth\/sign-in\?redirectUri=%2Faccount/);
	});

	test('4. sign out everywhere from elsewhere: the server render is signed out within 10 seconds', async ({ page }) => {
		await signIn(page);
		await control('/end-sessions', { email: ALICE });
		await expect
			.poll(
				async () => {
					const answer = await page.request.get('/account', { maxRedirects: 0, headers: { accept: 'text/html' } });
					return answer.status() === 302 ? new URL(answer.headers()['location'] ?? '', 'http://app').pathname : answer.status();
				},
				{ timeout: 10_000, intervals: [500] },
			)
			.toBe('/auth/sign-in');
	});

	test('5. a member removed in the console: the next API write is refused within 10 seconds', async ({ page }) => {
		await signIn(page, '/account', BOB);
		await control('/remove-member', { email: BOB, workspace: 'ws-acme' });
		await expect
			.poll(() => page.evaluate(() => fetch('/api/me', { method: 'POST' }).then((response) => response.status)), { timeout: 10_000, intervals: [500] })
			.toBe(401);
	});
});

test.describe('server session: workspaces', () => {
	test.use({ baseURL: SECOND_APP });

	test('6. a workspace switch renews the session for the new workspace; one that wants more assurance leaves it as it was', async ({ page }) => {
		await signIn(page);
		await expect(page.getByTestId('account-workspace')).toHaveText('Workspace: ws-acme');
		const switched = await page.evaluate(() => fetch('/auth/workspace', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ workspace: 'ws-globex' }) }).then((response) => response.status));
		expect(switched).toBe(200);
		await page.goto('/account');
		await expect(page.getByTestId('account-workspace')).toHaveText('Workspace: ws-globex');
		await control('/step-up', { workspace: 'ws-acme' });
		const refused = await page.evaluate(() => fetch('/auth/workspace', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ workspace: 'ws-acme' }) }).then((response) => response.status));
		expect(refused).toBe(401);
		await page.goto('/account');
		await expect(page.getByTestId('account-workspace')).toHaveText('Workspace: ws-globex');
	});
});
