// Serves the built app as a static host would: the file when there is one, else index.html (the router's addresses).
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';

const root = join(process.cwd(), 'dist/ng-app/browser');
const port = Number(process.env.APP_PORT ?? 4173);
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.json': 'application/json' };

createServer(async (req, res) => {
	const path = normalize(decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
	for (const file of [join(root, path), join(root, 'index.html')]) {
		try {
			const body = await readFile(file);
			res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' }).end(body);
			return;
		} catch {
			// next
		}
	}
	res.writeHead(404).end();
}).listen(port, '127.0.0.1', () => console.log(`app on http://127.0.0.1:${port}`));
