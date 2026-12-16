import { describe, expect, it } from 'vitest';
import { libFile } from './files';

/**
 * TBP-825: the README's "Supported versions" line says what the peer ranges say, and the CI builds the app from the packed
 * package on exactly those majors: the current Angular major and the one before.
 */
const pkg = JSON.parse(libFile('package.json')) as { peerDependencies: Record<string, string> };
const readme = libFile('README.md');
const MAJORS = ['21', '22'];

describe('supported versions (TBP-825)', () => {
	it('every Angular peer is the same range: the supported majors', () => {
		const angular = Object.entries(pkg.peerDependencies).filter(([name]) => name.startsWith('@angular/'));
		expect(angular.map(([name]) => name).sort()).toEqual(['@angular/common', '@angular/core', '@angular/platform-browser', '@angular/router']);
		for (const [, range] of angular) expect(range).toBe(MAJORS.map((major) => `^${major}.0.0`).join(' || '));
	});

	it('the README says the same majors and ranges', () => {
		const line = /\*\*Supported versions:\*\* ([^\n]+)/.exec(readme)?.[1] ?? '';
		expect(line).toContain(`Angular ${MAJORS.join(' and ')}`);
		expect(line).toContain(MAJORS.map((major) => `^${major}.0.0`).join(' || '));
	});

	it('the CI builds and smoke-tests the app from the packed package on each of them', () => {
		const workflow = libFile('../.github/workflows/supported-versions.yml');
		expect(workflow).toContain(`angular: [${MAJORS.map((major) => `'${major}'`).join(', ')}]`);
		const script = libFile('../scripts/consumer-app.sh');
		// The app is made by the Angular CLI's own starter, pinned to each major (TBP-1341).
		expect(script).toContain(`${MAJORS.join('|')}) CLI=`);
		expect(script).toContain('npx -y "@angular/cli@$CLI" new');
	});

	it('a version tag publishes only after those checks, under the prerelease id, never latest', () => {
		const pipeline = libFile('../.github/workflows/publish-pipeline.yml');
		expect(pipeline).toContain('uses: ./.github/workflows/supported-versions.yml');
		expect(pipeline).toContain('needs: [versions, unit]');
		expect(pipeline).toContain('publish-directory: dist');
		const publish = libFile('../.github/workflows/publish.yml');
		expect(publish).toContain('npm publish --provenance --access public --tag "$DIST_TAG"');
		expect(publish).toContain('""|latest|legacy-alpha)');
		expect(publish).not.toMatch(/npm publish --provenance --access public\s*$/m);
	});
});
