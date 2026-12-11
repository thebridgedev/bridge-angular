/**
 * The team panel speaks the screen's language (TBP-1247): its texts come from the plugin's catalogue, and the English
 * stays word for word what it was. Rendered in jsdom.
 */
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { render } from '../../../test/render';
import { setAppCopy } from '../../core/src/i18n';
import { PLUGIN_LOCALES } from '../../core/src/messages.testing';
import { whatOf, whoOf, type WordsEvent } from '../../activity-list/src/activity-words';
import { ConfirmDialog } from './confirm-dialog.component';

const sv = PLUGIN_LOCALES['sv']!;
/** The rendered HTML of the dialog. */
const html = async (props: Record<string, unknown> = {}) => {
	TestBed.resetTestingModule();
	return (await render(ConfirmDialog, { props })).body;
};
const escaped = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;');

beforeAll(() => {
	// jsdom has no modal dialogs: opening one only marks it open (the browser's own showModal does the rest).
	if (typeof HTMLDialogElement.prototype.showModal !== 'function') {
		HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
			this.setAttribute('open', '');
		};
	}
	if (typeof HTMLDialogElement.prototype.close !== 'function') {
		HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
			this.removeAttribute('open');
		};
	}
});

afterEach(() => setAppCopy(undefined, {}));

describe('the team panel in the screen\'s language', () => {
	it('shows the confirm dialog\'s defaults in English, word for word, when the app names no language', async () => {
		const body = await html({ open: true });
		expect(body).toContain('>Confirm</h3>');
		expect(body).toContain('>Are you sure?</p>');
		expect(body).toMatch(/>\s*Cancel\s*</);
	});

	it('shows them in Swedish for a Swedish app, and an app\'s own title still wins', async () => {
		setAppCopy('sv', {});
		const body = await html({ open: true });
		expect(body).toContain(`>${escaped(sv['team.confirm.title'])}</h3>`);
		expect(body).toContain(`>${escaped(sv['team.confirm.message'])}</p>`);
		expect(body).toContain(escaped(sv['team.cancel']));
		expect(sv['team.confirm.message']).not.toBe('Are you sure?');
		expect(await html({ open: true, title: 'Ta bort Anna?' })).toContain('>Ta bort Anna?</h3>');
	});

	it('words the activity log in the screen\'s language, with the person named in front when someone else did it', () => {
		const joined: WordsEvent = { type: 'accounts.member_joined', actor: { kind: 'service', id: 'accounts' }, data: { user: 'u-anna', firstName: 'Anna', via: 'company_login', role: 'ADMIN' } };
		expect(whatOf(joined)).toBe('Anna joined as Admin');
		expect(whoOf({ type: 'x', actor: { kind: 'app_key', id: null } })).toBe('A key');
		setAppCopy('sv', {});
		const sentence = sv['team.words.joinedAs'].replace('{role}', 'Admin');
		expect(whatOf(joined)).toBe(`Anna ${sentence.charAt(0).toLowerCase()}${sentence.slice(1)}`);
		expect(whoOf({ type: 'x', actor: { kind: 'app_key', id: null } })).toBe(sv['team.words.aKey']);
	});
});
