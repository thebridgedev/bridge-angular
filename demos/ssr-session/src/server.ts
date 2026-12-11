import { AngularNodeAppEngine, createNodeRequestHandler, isMainModule, writeResponseToNodeResponse } from '@angular/ssr/node';
import { bridgeSession } from '@nebulr-group/bridge-angular/server';
import { BridgeRefusal, createBridgeServer } from '@nebulr-group/bridge-auth-core/server';
import express from 'express';
import { join } from 'node:path';

const browserDistFolder = join(import.meta.dirname, '../browser');
const app = express();
const angularApp = new AngularNodeAppEngine();

app.use(express.static(browserDistFolder, { maxAge: '1y', index: false, redirect: false }));

// The server sign-in session (TBP-1319): BRIDGE_ISSUER, BRIDGE_APP_KEY and BRIDGE_SESSION_SECRET from the environment.
// The session routes sit under /auth, so the sign-in return is <app>/auth/callback.
app.use(bridgeSession({ session: { base: '/auth' } }));

// The app's own API: an ordinary bearer check (bridge-express or bridge-nestjs would do the same). Calls from the
// browser carry the cookies, which the middleware turned into the bearer; calls from the server render carry it too.
// Made on the first call: `ng build` loads this file without the server's secrets.
let api: ReturnType<typeof createBridgeServer> | null = null;
app.all('/api/me', async (req, res) => {
	const headers = new Headers();
	for (const [name, value] of Object.entries(req.headers)) if (typeof value === 'string') headers.set(name, value);
	try {
		// Polling, as bridgeSession: live notices cannot open beside Angular's server rendering (TBP-1325).
		api ??= createBridgeServer({ issuer: process.env['BRIDGE_ISSUER'] as string, appKey: process.env['BRIDGE_APP_KEY'] as string, revocationUpdates: 'polling' });
		const actor = await api.require({ headers, method: req.method });
		res.json({ id: actor?.id ?? null, email: actor?.email ?? null });
	} catch (failure) {
		if (!(failure instanceof BridgeRefusal)) throw failure;
		const answer = failure.response();
		res.status(answer.status).type('application/json').send(await answer.text());
	}
});

// Angular, with who is signed in as the request context.
app.use((req, res, next) => {
	angularApp
		.handle(req, { bridge: res.locals['bridge'] })
		.then((response) => (response ? writeResponseToNodeResponse(response, res) : next()))
		.catch(next);
});

if (isMainModule(import.meta.url)) {
	const port = Number(process.env['PORT'] ?? 3201);
	app.listen(port, (error) => {
		if (error) throw error;
		console.log(`ssr-session demo on http://localhost:${port}`);
	});
}

export const reqHandler = createNodeRequestHandler(app);
