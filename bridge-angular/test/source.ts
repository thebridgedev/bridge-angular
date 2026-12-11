import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/** A component's source, `.ts` and `.html` together, by its entry name (`sign-in-form`). */
export function componentSource(entry: string): string {
	const base = join(process.cwd(), 'internal', entry, 'src', `${entry}.component`);
	const ts = readFileSync(`${base}.ts`, 'utf8');
	return existsSync(`${base}.html`) ? `${ts}\n${readFileSync(`${base}.html`, 'utf8')}` : ts;
}
