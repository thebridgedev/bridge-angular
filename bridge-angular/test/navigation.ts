// Test stand-in for SvelteKit's goto in bridge-svelte's tests: the pages the client moved the app to.
import { setNavigate } from '../internal/core/src/client';

export const calls: { goto: string[] } = { goto: [] };
setNavigate((to: string) => {
	calls.goto.push(to);
});
