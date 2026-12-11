import { expect, test, type Page } from '@playwright/test';

/**
 * TBP-741 (TBP-1191): the app built from the packed package starts, and its sign-in works as a developer's app would. A
 * broken component, a missing file in the package or a route guard that lets a signed-out visitor in fails one of these.
 */

// Opens a page and waits until it says it is ready (html[data-ready]), never for a time.
async function open(page: Page, path: string) {
	const errors: string[] = [];
	page.on('pageerror', (error) => errors.push(error.message));
	await page.goto(path);
	await expect(page.locator('html[data-ready]')).toBeAttached();
	return errors;
}

test.describe('@TBP-741 the Angular app from the packed package', () => {
	test('the sign-in page renders its form', async ({ page }) => {
		const errors = await open(page, '/auth/sign-in');
		await expect(page.locator('input[type="email"]')).toBeVisible();
		await expect(page.locator('input[type="password"]')).toBeVisible();
		await expect(page.locator('form button[type="submit"]').first()).toBeVisible();
		// provideBridge added Bridge's stylesheet, and its rules apply (the primary button is not the browser's default).
		await expect(page.locator('style[data-bridge-styles]')).toHaveCount(1);
		const background = await page.locator('form button[type="submit"]').first().evaluate((el) => getComputedStyle(el).backgroundColor);
		expect(background).not.toBe('rgb(239, 239, 239)');
		expect(background).not.toBe('rgba(0, 0, 0, 0)');
		expect(errors).toEqual([]);
	});

	test('a protected page sends a signed-out visitor to sign-in', async ({ page }) => {
		const errors = await open(page, '/account');
		await expect(page).toHaveURL(/\/auth\/sign-in/);
		await expect(page.getByTestId('account')).toHaveCount(0);
		await expect(page.locator('input[type="email"]')).toBeVisible();
		expect(errors).toEqual([]);
	});

	test('a public page shows signed out', async ({ page }) => {
		const errors = await open(page, '/');
		await expect(page.getByTestId('home')).toBeVisible();
		expect(errors).toEqual([]);
	});
});
