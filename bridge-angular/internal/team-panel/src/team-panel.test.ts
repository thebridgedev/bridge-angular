import { describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { render } from '../../../test/render';
import { TeamPanel } from './team-panel.component';

/** The panel's tabs (not a bridge-svelte test: a render check of the port). Without the `teamManage` flag there is no Invites tab. */
describe('the team panel', () => {
	it('shows Members, Workspace and Profile to someone without the teamManage flag, Members first', async () => {
		TestBed.resetTestingModule();
		const view = await render(TeamPanel);
		expect(view.element.hasAttribute('data-bridge-team-panel')).toBe(true);
		const tabs = [...view.element.querySelectorAll('nav.bridge-team-tabs button.bridge-team-tab')].map((b) => b.textContent?.trim());
		expect(tabs).toEqual(['Members', 'Workspace', 'Profile']);
		expect(view.element.querySelector('[data-bridge-team-users]')).not.toBeNull();
		(view.element.querySelectorAll('button.bridge-team-tab')[2] as HTMLButtonElement).click();
		await view.html();
		expect(view.element.querySelector('bridge-profile-form[data-bridge-team-profile]')).not.toBeNull();
	});

	it('starts on the tab the app names, and leaves out the tabs it turns off', async () => {
		TestBed.resetTestingModule();
		const view = await render(TeamPanel, { props: { defaultTab: 'workspace', showProfileTab: false, showActivityTab: true } });
		const tabs = [...view.element.querySelectorAll('button.bridge-team-tab')];
		expect(tabs.map((b) => b.textContent?.trim())).toEqual(['Members', 'Workspace']);
		expect(tabs[1]?.getAttribute('data-active')).toBe('true');
		expect(view.element.querySelector('bridge-workspace-form[data-bridge-team-workspace]')).not.toBeNull();
	});
});
