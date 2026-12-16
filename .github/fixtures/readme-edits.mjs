// The README's edits to files the starter (`ng new`) made, applied as a developer would: each edit finds the starter's
// own line and changes only that, so whatever else the starter put there stays (TBP-1341). An edit whose line is not
// there fails: the starter changed, and the README may need to say something new.
//   node readme-edits.mjs <app dir>
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const app = process.argv[2] ?? '.';

function edit(file, changes) {
	const path = join(app, file);
	let text = readFileSync(path, 'utf8');
	for (const [find, replace] of changes) {
		if (!(typeof find === 'string' ? text.includes(find) : find.test(text))) {
			console.error(`readme-edits: ${file} has no ${find}; the starter changed`);
			process.exit(1);
		}
		text = text.replace(find, replace);
	}
	writeFileSync(path, text);
	console.log(`readme-edits: ${file}`);
}

// src/app/app.config.ts: provideBridge with the issuer from the environment and the route rules, after provideRouter.
edit('src/app/app.config.ts', [
	[/^/, "import { provideBridge } from '@nebulr-group/bridge-angular';\nimport { environment } from '../environments/environment';\n"],
	['provideRouter(routes)', "provideRouter(routes),\n    provideBridge({ issuer: environment.bridgeIssuer, rules: [{ match: '/', public: true }] })"],
]);

// src/app/app.routes.server.ts (an app made with --ssr): every page rendered on the server, where the starter prerenders
// them (Bridge's pages cannot be prerendered, and a prerendered page knows nobody).
if (existsSync(join(app, 'src/app/app.routes.server.ts'))) {
	edit('src/app/app.routes.server.ts', [[/path: '\*\*',(\s*)renderMode: RenderMode\.Prerender/, "path: '**',$1renderMode: RenderMode.Server"]]);
}

// src/server.ts (an app made with --ssr): bridgeSession after express.static, before Angular's handler, and who is
// signed in passed to the render.
if (existsSync(join(app, 'src/server.ts'))) {
	edit('src/server.ts', [
		[/^/, "import { bridgeSession } from '@nebulr-group/bridge-angular/server';\n"],
		[/\napp\.use\(\(req, res, next\) => \{/, '\napp.use(bridgeSession()); // after express.static, before Angular\'s handler\n\napp.use((req, res, next) => {'],
		['.handle(req)', ".handle(req, { bridge: res.locals['bridge'] }) // who is signed in, for the render"],
	]);
}
