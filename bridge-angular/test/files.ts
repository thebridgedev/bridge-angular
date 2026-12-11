import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** A file of the package, by its path from bridge-angular/ (tests run there; jsdom's import.meta.url is not a file URL). */
export function libFile(path: string): string {
	return readFileSync(join(process.cwd(), path), 'utf8');
}
