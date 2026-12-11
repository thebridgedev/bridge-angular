import { afterEach, describe, expect, it } from 'vitest';
import { render } from '../../../test/render';
import { cancelRecheck, confirmItIsYou } from '../../core/src/recheck';
import { clearNotice, showNotice } from '../../core/src/notice';
import { closeUpgrade, openUpgrade } from '../../core/src/upgrade';
import { libFile } from '../../../test/files';
import { BridgeBootstrap } from './bootstrap.component';

/** bridge-svelte's <BridgeBootstrap> renders the dialogs the page opens and the notices; here too, with the dialogs loaded on first open. */
const settle = async (rendered: Awaited<ReturnType<typeof render>>, until: () => boolean) => {
	for (let i = 0; i < 50 && !until(); i++) {
		await new Promise((resolve) => setTimeout(resolve, 10));
		await rendered.html();
	}
};

afterEach(() => {
	closeUpgrade();
	cancelRecheck();
	clearNotice();
});

describe('<bridge-bootstrap>', () => {
	it('shows the app\'s content and nothing else while nothing is open', async () => {
		const rendered = await render(BridgeBootstrap);
		expect(rendered.element.querySelector('[data-bridge-upgrade-dialog], [data-bridge-recheck-dialog], [data-bridge-notice]')).toBeNull();
	});

	it('opens the upgrade dialog a plan limit asks for', async () => {
		const rendered = await render(BridgeBootstrap);
		openUpgrade({ kind: 'limit', metric: 'projects', used: 3, limit: 3 });
		await settle(rendered, () => rendered.element.querySelector('[data-bridge-upgrade-dialog]') !== null);
		expect(rendered.element.querySelector('[data-bridge-upgrade-dialog]')).not.toBeNull();
		closeUpgrade();
		await rendered.html();
		expect(rendered.element.querySelector('[data-bridge-upgrade-dialog]')).toBeNull();
	});

	it('opens the "confirm it is you" dialog confirmItIsYou() asks for', async () => {
		const rendered = await render(BridgeBootstrap);
		void confirmItIsYou().catch(() => undefined);
		await settle(rendered, () => rendered.element.querySelector('[data-bridge-recheck-dialog]') !== null);
		expect(rendered.element.querySelector('[data-bridge-recheck-dialog]')).not.toBeNull();
	});

	it('says a step that went well in a notice', async () => {
		const rendered = await render(BridgeBootstrap);
		showNotice('Saved.');
		await rendered.html();
		expect(rendered.element.querySelector('[data-bridge-notice]')?.textContent).toContain('Saved.');
	});

	it('loads the two dialogs on first open, so they are not in the app\'s first bundle', () => {
		const source = libFile('internal/bootstrap/src/bootstrap.component.ts');
		expect(source).not.toMatch(/^import [^\n]*internal\/(upgrade|recheck)-dialog/m);
		expect(source).toContain("import('@nebulr-group/bridge-angular/internal/upgrade-dialog')");
		expect(source).toContain("import('@nebulr-group/bridge-angular/internal/recheck-dialog')");
	});
});
