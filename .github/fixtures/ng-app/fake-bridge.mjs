// A fake Bridge for the smoke test: auth-core's own test issuer (`@nebulr-group/bridge-auth-core/testing`), served over
// HTTP on localhost so the built app can reach it from the browser. No stage app, no secret.
import { createServer } from 'node:http';
import { createFakeIssuer } from '@nebulr-group/bridge-auth-core/testing';

const port = Number(process.env.FAKE_BRIDGE_PORT ?? 4799);
const origin = `http://localhost:${port}`;
// The server-rendered app (ng-ssr-app) signs people in on its server with a sign-in request (TBP-1319): its return is listed.
const ssrApp = `http://127.0.0.1:${process.env.SSR_APP_PORT ?? 4174}`;
const issuer = createFakeIssuer({ origin, appId: 'app-test', returns: [`${ssrApp}/auth/session/callback`] });

createServer(async (req, res) => {
	const cors = {
		'access-control-allow-origin': req.headers.origin ?? '*',
		'access-control-allow-credentials': 'true',
		'access-control-allow-headers': req.headers['access-control-request-headers'] ?? '*',
		'access-control-allow-methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
		'access-control-expose-headers': '*',
		vary: 'origin'
	};
	if (req.method === 'OPTIONS') {
		res.writeHead(204, cors).end();
		return;
	}
	const chunks = [];
	for await (const chunk of req) chunks.push(chunk);
	const body = chunks.length > 0 && req.method !== 'GET' && req.method !== 'HEAD' ? Buffer.concat(chunks) : undefined;
	const headers = new Headers();
	for (const [name, value] of Object.entries(req.headers)) if (typeof value === 'string') headers.set(name, value);
	try {
		const answer = await issuer.fetch(new Request(`${origin}${req.url}`, { method: req.method, headers, body }));
		const out = { ...cors };
		answer.headers.forEach((value, name) => {
			if (!name.startsWith('access-control-')) out[name] = value;
		});
		res.writeHead(answer.status, out).end(Buffer.from(await answer.arrayBuffer()));
	} catch (error) {
		res.writeHead(500, cors).end(String(error));
	}
}).listen(port, '127.0.0.1', () => console.log(`fake Bridge on ${origin}`));
