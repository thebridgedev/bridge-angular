import { describe, expect, it } from 'vitest';
import { libFile } from '../../../test/files';
import { VERSION } from './version.js';

describe('the version bridge-angular tells Bridge (TBP-868)', () => {
	it('is the one its package.json says', () => {
		const pkg = JSON.parse(libFile('package.json')) as { version: string };
		expect(VERSION).toBe(pkg.version);
	});
});
