import { describe, expect, it } from 'vitest';
import * as core from '@nebulr-group/bridge-angular/internal/core';
import { libFile } from '../../test/files';
import { buildingAt, SERVER_PART, VERSION } from './shared';

describe("the server entry's copies of what it shares with the app's side", () => {
	it('are the same: the version, the key on res.locals.bridge, how a build is told apart', () => {
		expect(VERSION).toBe(core.VERSION);
		expect(SERVER_PART).toBe(core.SERVER_PART);
		expect(buildingAt.toString()).toBe(core.buildingAt.toString());
	});

	it('the server entry imports only types from the browser package', () => {
		const source = libFile('server/src/index.ts');
		for (const line of source.split('\n').filter((each) => each.startsWith('import ') && each.includes("from '@nebulr-group/bridge-angular"))) expect(line).toMatch(/^import type /);
	});
});
