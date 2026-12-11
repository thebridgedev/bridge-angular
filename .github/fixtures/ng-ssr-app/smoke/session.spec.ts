import { expect, test } from '@playwright/test';

/**
 * TBP-1319: the Angular app with server rendering, from the packed package, runs the server sign-in session: the server
 * decides a protected page before any HTML, renders a public page with the session state (and no token), and starts a
 * sign-in for the page's forms.
 */
test.describe('@TBP-1319 the server-rendered Angular app from the packed package', () => {
	test('a protected page is refused by the server before any HTML', async ({ request }) => {
		const page = await request.get('/account', { maxRedirects: 0, headers: { accept: 'text/html' } });
		expect(page.status()).toBe(302);
		expect(page.headers()['location']).toBe('/auth/sign-in?redirectUri=%2Faccount');
		expect(await page.text()).not.toContain('data-testid="account"');
	});

	test('a public page renders on the server with the session state, never a token', async ({ browser }) => {
		const plain = await browser.newContext({ javaScriptEnabled: false });
		const tab = await plain.newPage();
		const answer = await tab.goto('/');
		await expect(tab.getByTestId('home')).toHaveText('Home: signed-out');
		const html = (await answer?.text()) ?? '';
		expect(html).toContain('"bridge-session"');
		expect(html).not.toMatch(/eyJ[\w-]+\.[\w-]+\.[\w-]+/);
		await plain.close();
	});

	test('the sign-in page, hydrated, starts one sign-in on the server and shows the form', async ({ page }) => {
		const errors: string[] = [];
		page.on('pageerror', (error) => errors.push(error.message));
		let starts = 0;
		page.on('request', (request) => {
			if (request.method() === 'POST' && new URL(request.url()).pathname === '/auth/session/start') starts += 1;
		});
		await page.goto('/account');
		await expect(page).toHaveURL(/\/auth\/sign-in\?redirectUri=%2Faccount/);
		await expect(page.locator('input[type="email"]')).toBeVisible();
		expect(starts).toBe(1);
		expect(errors).toEqual([]);
	});
});
