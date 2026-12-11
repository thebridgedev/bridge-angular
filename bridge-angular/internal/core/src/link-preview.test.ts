import { afterEach, describe, expect, it } from 'vitest';
import { memoryStorage, readEmailLink } from '@nebulr-group/bridge-auth-core';
import { createFakeIssuer, fakeWebAuthn } from '@nebulr-group/bridge-auth-core/testing';
import { componentSource } from '../../../test/source';
import { resetClient, startClient } from './client.js';
import { resolveConfig } from './config.js';
import { previewLink } from './link-preview.js';

/** Email links are shown before they are used: one button, nothing spent until it is pressed (TBP-55). */

const PASSWORD = 'correct horse battery';

function setup(options: Parameters<typeof createFakeIssuer>[0] = {}) {
	const fake = createFakeIssuer({ methods: ['password', 'magicLink', 'passkeys'], ...options });
	fake.addPerson({ email: 'alice@acme.test', password: PASSWORD, workspaces: [{ id: 'ws', name: 'Acme' }] });
	const shared = memoryStorage();
	const client = startClient(resolveConfig({ issuer: fake.issuer }, undefined), { fetch: fake.fetch, storage: memoryStorage(), signUpStorage: shared, autoRefresh: false, locks: null, tabChannel: null, live: false, webauthn: fakeWebAuthn() });
	return { fake, client };
}

afterEach(() => resetClient());

describe('looking at a link spends nothing', () => {
	it('a scanner that opens a sign-up link first spoils nothing: the person can still finish', async () => {
		const { fake, client } = setup();
		await client.signUp.start({ email: 'new@acme.test', password: PASSWORD, workspace: true });
		const token = fake.lastLink('new@acme.test', 'verify-sign-up')!;
		expect(await previewLink(token)).toBe('open');
		expect(await previewLink(token)).toBe('open');
		const step = await client.signUp.finish(token);
		expect(step.done || step.next === 'workspace').toBe(true);
	});

	it('a sign-in link, a password link and a passkey setup link survive being looked at', async () => {
		const { fake, client } = setup();
		await client.magicLink.start('alice@acme.test');
		const sign = fake.lastLink('alice@acme.test', 'magic-link')!;
		expect(await previewLink(sign)).toBe('open');
		await expect(client.magicLink.finish(sign)).resolves.toMatchObject({ done: true });

		await client.password.forgot('alice@acme.test');
		const reset = fake.lastLink('alice@acme.test', 'reset-password')!;
		expect(await previewLink(reset)).toBe('open');
		await expect(client.password.set(reset, 'a brand new password')).resolves.toHaveProperty('afterReset');

		await client.passkeys.setupLink.request('alice@acme.test');
		const passkey = fake.lastLink('alice@acme.test', 'passkey-setup')!;
		expect(await previewLink(passkey)).toBe('open');
		await expect(client.passkeys.setupLink.finish(passkey)).resolves.toMatchObject({ done: true });
	});

	it('says used for a link that was used, and expired for one past its time or unknown', async () => {
		let now = Date.now();
		const { fake, client } = setup({ now: () => now });
		await client.password.forgot('alice@acme.test');
		const used = fake.lastLink('alice@acme.test', 'reset-password')!;
		await client.password.set(used, 'a brand new password');
		expect(await previewLink(used)).toBe('used');
		await client.magicLink.start('alice@acme.test');
		const old = fake.lastLink('alice@acme.test', 'magic-link')!;
		now += 20 * 60 * 1000;
		expect(await previewLink(old)).toBe('expired');
		expect(await previewLink('0123456789abcdefghijkl')).toBe('expired');
	});

	it('takes a link as open when Bridge cannot say, so links sent before the preview still work', async () => {
		const { fake } = setup({ metadata: 'standard' });
		expect(await previewLink('anything')).toBe('open');
		expect(fake.requests.some((each) => each.path.endsWith('/links/preview'))).toBe(false);
	});

	it('keeps the link format: the token is in the fragment, as #bridge=<step>&token=<secret>', () => {
		const secret = '4f9KqL2xP7mN8vB3tY6wZa';
		expect(secret).toHaveLength(22);
		for (const step of ['verify-email', 'magic-link', 'reset-password', 'passkey-setup'] as const) {
			expect(readEmailLink(`https://acme.test/auth/login#bridge=${step}&token=${secret}`)).toEqual({ kind: step, token: secret });
		}
	});
});

describe('the pages a link opens', () => {
	const source = (entry: string) => componentSource(entry);
	/** The code that runs when the page opens: its afterNextRender, and the method it hands over to. */
	const onOpenOf = (text: string) => {
		const opened = /afterNextRender\(([\s\S]*?)\n\t\t\}\);/.exec(text)?.[1] ?? /afterNextRender\(\(\) => void this\.(\w+)\(\)\)/.exec(text)?.[0] ?? '';
		const handed = /void this\.(\w+)\(\)\)/.exec(opened)?.[1];
		const method = handed === undefined ? '' : (new RegExp(`(?:private|protected) (?:async )?${handed}\\(\\)[^{]*\\{([\\s\\S]*?)\\n\\t\\}`).exec(text)?.[1] ?? '');
		return `${opened}\n${method}`;
	};

	it('the code that runs when a link page opens is found (so the checks below check something)', () => {
		for (const entry of ['verify-email', 'magic-link-landing', 'passkey-setup-landing']) expect(onOpenOf(source(entry)).trim().length, entry).toBeGreaterThan(20);
	});

	it('the sign-up and sign-in link pages finish nothing when opened: only their button does', () => {
		expect(onOpenOf(source('verify-email'))).not.toMatch(/finishSignUp|bounded\(/);
		expect(onOpenOf(source('magic-link-landing'))).not.toMatch(/magicLink\.finish/);
		expect(source('verify-email')).toMatch(/<bridge-link-confirm[^>]*\[onconfirm\]="confirm"/);
		expect(source('magic-link-landing')).toMatch(/<bridge-link-confirm[^>]*\[onconfirm\]="confirm"/);
	});

	it('the passkey setup page uses the link only when its button is pressed', () => {
		expect(onOpenOf(source('passkey-setup-landing'))).not.toMatch(/setupLink\.finish/);
		expect(source('passkey-setup-landing')).toMatch(/data-bridge-passkey-create \(click\)="create\(\)"/);
	});

	it('every link page says "used" or "expired" with a way to get a new link', () => {
		for (const entry of ['verify-email', 'magic-link-landing', 'passkey-setup-landing', 'set-password']) expect(source(entry), entry).toMatch(/<bridge-link-gone/);
		expect(source('link-gone')).toMatch(/link\.used/);
		expect(source('link-gone')).toMatch(/link\.expired/);
		expect(source('link-gone')).toMatch(/link\.getNew/);
	});

	it('tells the browser not to pass the page\'s address on to other sites', () => {
		expect(source('no-referrer')).toMatch(/meta\.name = 'referrer';\s*meta\.content = 'no-referrer';/);
		for (const entry of ['link-confirm', 'link-gone', 'passkey-setup-landing', 'set-password']) expect(source(entry), entry).toMatch(/<bridge-no-referrer/);
	});
});
