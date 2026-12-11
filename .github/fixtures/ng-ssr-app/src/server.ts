import { AngularNodeAppEngine, createNodeRequestHandler, isMainModule, writeResponseToNodeResponse } from '@angular/ssr/node';
import { bridgeSession } from '@nebulr-group/bridge-angular/server';
import express from 'express';
import { join } from 'node:path';

const browserDistFolder = join(import.meta.dirname, '../browser');
const app = express();
const angularApp = new AngularNodeAppEngine();

app.use(express.static(browserDistFolder, { maxAge: '1y', index: false, redirect: false }));

// Bridge: the server sign-in session (BRIDGE_ISSUER, BRIDGE_APP_KEY, BRIDGE_SESSION_SECRET from the environment).
app.use(bridgeSession());

app.use((req, res, next) => {
	angularApp
		// Bridge: who is signed in, for the render.
		.handle(req, { bridge: res.locals['bridge'] })
		.then((response) => (response ? writeResponseToNodeResponse(response, res) : next()))
		.catch(next);
});

if (isMainModule(import.meta.url)) {
	const port = Number(process.env['PORT'] ?? 4174);
	app.listen(port, '127.0.0.1', (error) => {
		if (error) throw error;
		console.log(`ng-ssr-app on http://127.0.0.1:${port}`);
	});
}

export const reqHandler = createNodeRequestHandler(app);
