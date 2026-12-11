import angular from '@analogjs/vite-plugin-angular';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

/**
 * Unit tests run in jsdom against auth-core's fake issuer, as bridge-svelte's do. Test files live next to the code
 * (`*.test.ts`); ng-packagr never compiles them (they are not reachable from an entry point).
 */
export default defineConfig({
	plugins: [angular({ tsconfig: here('./tsconfig.spec.json'), jit: false })],
	resolve: {
		alias: [
			{ find: /^@nebulr-group\/bridge-angular\/internal\/([^/]+)$/, replacement: here('./internal/$1/src/index.ts') },
			{ find: /^@nebulr-group\/bridge-angular\/(auth|profile|billing|team|server)$/, replacement: here('./$1/src/index.ts') },
			{ find: /^@nebulr-group\/bridge-angular$/, replacement: here('./src/public-api.ts') },
		],
	},
	test: {
		include: ['internal/**/*.test.ts', 'src/**/*.test.ts', 'server/**/*.test.ts', 'test/**/*.test.ts'],
		exclude: ['test/pending/**', '**/node_modules/**'],
		environment: 'jsdom',
		globals: false,
		setupFiles: [here('./test/setup.ts')],
		testTimeout: 10000,
		pool: 'threads',
	},
});
