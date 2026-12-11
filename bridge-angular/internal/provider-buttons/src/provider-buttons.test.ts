import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { render } from '../../../test/render';
import { componentSource } from '../../../test/source';
import { inWebOrder, isDarkColour, onDarkSurface, parseColour, providerWording } from '../../core/src/provider-buttons';
import { translator } from '../../core/src/i18n';
import { SocialButtons } from '@nebulr-group/bridge-angular/internal/social-buttons';
import { PasskeyIcon } from '@nebulr-group/bridge-angular/internal/passkey-icon';
import { ProviderButtons } from './provider-buttons.component';

/** TBP-1284: each provider's button as its brand rules draw it (mockup approved by the owner, 10 Dec 2026). */

const css = readFileSync(join(process.cwd(), 'styles.css'), 'utf8');
const ALL = ['google', 'linkedin', 'facebook', 'github', 'azure', 'apple'] as const;

const buttons = (html: string) => [...html.matchAll(/data-bridge-social-provider="([a-z]+)"/g)].map((m) => m[1]);
const words = (html: string) => [...html.matchAll(/<span>([^<]*)<\/span>/g)].map((m) => m[1]);
const body = async (component: Parameters<typeof render>[0], props: Record<string, unknown> = {}) => {
	TestBed.resetTestingModule();
	return (await render(component, { props })).body;
};
/** The class of the button of a provider (Angular writes the attributes in its own order). */
const classOf = (html: string, provider: string) => {
	const tag = new RegExp(`<button[^>]*data-bridge-social-provider="${provider}"[^>]*>`).exec(html)?.[0] ?? '';
	return /class="([^"]*)"/.exec(tag)?.[1] ?? '';
};

describe('the order on the web', () => {
	it('is Google, Apple, Microsoft, GitHub, LinkedIn, Facebook, whatever order the server sends', () => {
		expect(inWebOrder(ALL)).toEqual(['google', 'apple', 'azure', 'github', 'linkedin', 'facebook']);
		expect(inWebOrder(['apple', 'facebook', 'google'])).toEqual(['google', 'apple', 'facebook']);
		expect(inWebOrder(['github', 'github'])).toEqual(['github']);
	});

	it('shows only the providers the app switched on, in that order', async () => {
		expect(buttons(await body(SocialButtons, { providers: ALL }))).toEqual(['google', 'apple', 'azure', 'github', 'linkedin', 'facebook']);
		expect(buttons(await body(SocialButtons, { providers: ['facebook', 'apple'] }))).toEqual(['apple', 'facebook']);
		expect(await body(SocialButtons, { providers: [] })).not.toContain('data-bridge-social');
	});
});

describe('the words each provider allows', () => {
	it('says "Sign in with Microsoft" and "Continue with" for the others, on sign-in and sign-up alike', async () => {
		for (const intent of ['sign-in', 'sign-up'] as const) {
			expect(words(await body(SocialButtons, { providers: ALL, intent }))).toEqual(['Continue with Google', 'Continue with Apple', 'Sign in with Microsoft', 'Continue with GitHub', 'Continue with LinkedIn', 'Continue with Facebook']);
		}
	});

	it('says "Sign up with" on the no-account button where the provider has that title, never "Create an account with"', async () => {
		const out = await body(ProviderButtons, { providers: ALL, intent: 'sign-up', wording: 'sign-up' });
		expect(words(out)).toEqual(['Sign up with Google', 'Sign up with Apple', 'Sign in with Microsoft', 'Sign up with GitHub', 'Sign up with LinkedIn', 'Continue with Facebook']);
		expect(out).not.toMatch(/Create an account/);
		expect(providerWording('azure', 'sign-up')).toBe('social.signInWith');
		expect(providerWording('facebook', 'sign-up')).toBe('social.continueWith');
	});

	it("ignores the deprecated label: the provider's words stay", async () => {
		expect(words(await body(SocialButtons, { providers: ['google'], label: (name: string) => `Log in using ${name}` }))).toEqual(['Continue with Google']);
	});

	it('has the words in every language', () => {
		expect(translator(undefined, 'sv')('social.signInWith', { provider: 'Microsoft' })).toBe('Logga in med Microsoft');
		expect(translator(undefined, 'de')('social.createAccount', { provider: 'Google' })).toBe('Mit Google registrieren');
	});

	it("the sign-in form's no-account button says the sign-up words", () => {
		const form = componentSource('sign-in-form');
		expect(form).toMatch(/<bridge-provider-buttons \[providers\]="\[noAccountWith\(\)!\]" intent="sign-up" wording="sign-up"/);
		expect(form).not.toMatch(/social\.createAccount/);
	});
});

describe("each provider's logo and look", () => {
	it("every button has its provider's logo, not recolourable: images, or the provider's own vector with its own colours", async () => {
		const out = await body(SocialButtons, { providers: ALL });
		const logos = [...out.matchAll(/<button[^>]*data-bridge-social-provider="([a-z]+)"[^>]*>([\s\S]*?)<\/button>/g)];
		expect(logos).toHaveLength(6);
		for (const [, provider, inner] of logos) {
			expect(inner, provider).toMatch(/class="bridge-social-logo/);
			expect(inner, provider).not.toMatch(/currentColor/);
		}
		expect(out).toMatch(/fill="#f25022"[\s\S]*fill="#00a4ef"[\s\S]*fill="#7fba00"[\s\S]*fill="#ffb900"/);
		// The image logos are the providers' PNG files, shipped inside the package as data: addresses.
		for (const provider of ['google', 'apple', 'linkedin', 'facebook']) {
			const inner = logos.find((l) => l[1] === provider)?.[2] ?? '';
			expect(inner, provider).toMatch(/<img[^>]*src="data:image\/png;base64,/);
		}
	});

	it("GitHub, LinkedIn and Facebook sit on Bridge's secondary button; Apple, Google and Microsoft on their own", async () => {
		const out = await body(SocialButtons, { providers: ALL });
		for (const p of ['github', 'linkedin', 'facebook']) expect(classOf(out, p).split(' '), p).toContain('bridge-btn-secondary');
		for (const p of ['apple', 'google', 'azure']) expect(classOf(out, p).split(' '), p).not.toContain('bridge-btn-secondary');
		for (const p of ALL) expect(classOf(out, p).split(' '), p).toEqual(expect.arrayContaining(['bridge-btn', 'bridge-social-btn', `bridge-social-${p}`]));
	});

	it("the providers' colours are their own values, light and dark, and no theme token but the corner radius", () => {
		const rules = css.slice(css.indexOf("The providers' buttons (TBP-1284)"), css.indexOf('.bridge-backup-code'));
		expect(rules).toMatch(/\.bridge-social-apple \{\s*background: #000;\s*color: #fff;/);
		expect(rules).toMatch(/scheme="dark"\] \.bridge-social-apple \{ background: #fff; color: #000;/);
		expect(rules).toMatch(/\.bridge-social-google \{\s*background: #fff;\s*color: #1f1f1f;\s*border: 1px solid #747775;/);
		expect(rules).toMatch(/scheme="dark"\] \.bridge-social-google \{ background: #131314; color: #e3e3e3; border-color: #8e918f;/);
		expect(rules).toMatch(/\.bridge-social-azure \{\s*background: #fff;\s*color: #5e5e5e;\s*border: 1px solid #8c8c8c;/);
		expect(rules).toMatch(/scheme="dark"\] \.bridge-social-azure \{ background: #2f2f2f; color: #fff;/);
		expect([...rules.matchAll(/var\((--bridge-[a-z-]+)/g)].map((m) => m[1])).toEqual(['--bridge-border-radius']);
	});

	it('is light until the browser says the surface is dark', async () => {
		expect(await body(SocialButtons, { providers: ALL })).toContain('data-bridge-social-scheme="light"');
	});
});

describe('a dark surface', () => {
	it('reads the computed colours', () => {
		expect(parseColour('rgb(30, 28, 42)')).toEqual([30, 28, 42, 1]);
		expect(parseColour('rgba(0, 0, 0, 0)')).toEqual([0, 0, 0, 0]);
		expect(isDarkColour('rgb(30, 28, 42)')).toBe(true);
		expect(isDarkColour('rgb(255, 255, 255)')).toBe(false);
		expect(isDarkColour('rgba(0, 0, 0, 0)')).toBeNull();
		expect(isDarkColour('color(srgb 0.1 0.1 0.12)')).toBe(true);
	});

	type Fake = { parentElement: Fake | null; bg: string; scheme?: string };
	const style = (e: Element) => ({ backgroundColor: (e as unknown as Fake).bg, colorScheme: (e as unknown as Fake).scheme ?? 'normal' }) as CSSStyleDeclaration;
	const at = (chain: Array<{ bg: string; scheme?: string }>): Element => {
		let parent: Fake | null = null;
		for (const node of [...chain].reverse()) parent = { ...node, parentElement: parent };
		return parent as unknown as Element;
	};

	it('is the first background behind the buttons that is not transparent: the card, then the page', () => {
		expect(onDarkSurface(at([{ bg: 'rgba(0, 0, 0, 0)' }, { bg: 'rgb(30, 28, 42)' }, { bg: 'rgb(255, 255, 255)' }]), style)).toBe(true);
		expect(onDarkSurface(at([{ bg: 'rgba(0, 0, 0, 0)' }, { bg: 'rgb(246, 247, 251)' }]), style)).toBe(false);
	});

	it("with no background anywhere, is the page's colour scheme", () => {
		expect(onDarkSurface(at([{ bg: 'rgba(0, 0, 0, 0)', scheme: 'dark' }]), style, () => false)).toBe(true);
		expect(onDarkSurface(at([{ bg: 'rgba(0, 0, 0, 0)', scheme: 'light dark' }]), style, () => true)).toBe(true);
		expect(onDarkSurface(at([{ bg: 'rgba(0, 0, 0, 0)', scheme: 'light dark' }]), style, () => false)).toBe(false);
		expect(onDarkSurface(at([{ bg: 'rgba(0, 0, 0, 0)' }]), style, () => true)).toBe(false);
	});
});

describe("the passkey button: FIDO's passkey icon (TBP-1284)", () => {
	it("the passkey button shows FIDO's mark A, not a drawn key", () => {
		const form = componentSource('sign-in-form');
		const button = /<button[^>]*data-bridge-passkey-sign-in[^>]*>([\s\S]*?)<\/button>/.exec(form)?.[1] ?? '';
		expect(button).toContain('<bridge-passkey-icon />');
		expect(button).not.toMatch(/<svg/);
	});

	it("uses FIDO's own files, the colour mark for dark text and the reverse mark for light text, never recoloured", () => {
		const icon = componentSource('passkey-icon');
		const logos = readFileSync(join(process.cwd(), 'internal/passkey-icon/src/logos.ts'), 'utf8');
		// The files are FIDO's PNGs, as they are, inside the package.
		const file = (name: string) => `data:image/png;base64,${readFileSync(join(process.cwd(), `internal/passkey-icon/src/logos/${name}`)).toString('base64')}`;
		expect(logos).toContain(`export const markA = '${file('fido-passkey-mark-a.png')}'`);
		expect(logos).toContain(`export const markAReverse = '${file('fido-passkey-mark-a-reverse.png')}'`);
		expect(icon).toMatch(/import \{ markA, markAReverse \} from '\.\/logos'/);
		expect(icon).toMatch(/\[src\]="lightText\(\) \? markAReverse : markA"/);
		expect(icon).not.toMatch(/currentColor|fill=|mask|style=/);
		const rule = css.slice(css.indexOf('.bridge-way-icon.bridge-passkey-icon {'), css.indexOf('.bridge-form-group {'));
		expect(rule).toMatch(/filter: none;/);
		expect(rule).not.toMatch(/var\(--bridge/);
	});

	it('is the colour mark until the browser says the text is light', async () => {
		const out = await body(PasskeyIcon);
		expect(out).toMatch(/data-bridge-passkey-icon="colour"/);
		expect(out).toMatch(/alt=""/);
	});

	it('the credit line is in the NOTICE (and the README, once the package has one)', () => {
		const files = ['NOTICE', 'README.md'].map((f) => join(process.cwd(), f));
		expect(existsSync(files[0]!)).toBe(true);
		for (const f of files.filter((f) => existsSync(f))) expect(readFileSync(f, 'utf8')).toContain('The passkey icon is a trademark of FIDO Alliance, Inc.');
	});
});

describe('the provider logos ship inside the package', () => {
	it('are the PNG files as they are, as data: addresses', () => {
		const logos = readFileSync(join(process.cwd(), 'internal/provider-buttons/src/logos.ts'), 'utf8');
		const file = (name: string) => `data:image/png;base64,${readFileSync(join(process.cwd(), `internal/provider-buttons/src/logos/${name}`)).toString('base64')}`;
		expect(logos).toContain(`export const googleG = '${file('google-g.png')}'`);
		expect(logos).toContain(`export const appleOnBlack = '${file('apple-logo-white.png')}'`);
		expect(logos).toContain(`export const appleOnWhite = '${file('apple-logo-black.png')}'`);
		expect(logos).toContain(`export const linkedinBug = '${file('linkedin-in-bug.png')}'`);
		expect(logos).toContain(`export const facebookLogo = '${file('facebook-logo.png')}'`);
	});
});
