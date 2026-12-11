import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { addStyles } from '../internal/core/src/provide';
import { BRIDGE_STYLES } from '../internal/styles/src/index';

/**
 * The stylesheet provideBridge() adds is styles.css (minified by scripts/gen-styles.mjs), loaded after the app's first
 * bundle so it does not count against Angular's initial budget.
 */
describe('the stylesheet provideBridge() adds', () => {
	it('is styles.css as it is now', () => {
		expect(() => execFileSync(process.execPath, ['scripts/gen-styles.mjs', '--check'], { stdio: 'pipe' })).not.toThrow();
		expect(BRIDGE_STYLES).toContain('@layer');
		expect(BRIDGE_STYLES).toContain('.bridge-btn');
	});

	it('goes first in the head, once, with the app\'s CSP nonce', async () => {
		document.head.innerHTML = '<link rel="stylesheet" href="app.css">';
		await addStyles(document, 'n0nce');
		await addStyles(document, 'n0nce');
		const added = document.head.querySelectorAll('style[data-bridge-styles]');
		expect(added).toHaveLength(1);
		expect(document.head.firstElementChild).toBe(added[0]);
		expect(added[0].getAttribute('nonce')).toBe('n0nce');
		document.head.innerHTML = '';
	});
});
