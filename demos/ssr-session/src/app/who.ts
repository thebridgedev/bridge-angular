import { inject, REQUEST_CONTEXT } from '@angular/core';
import { session, type SessionState } from '@nebulr-group/bridge-angular';

/**
 * Who is signed in, on the server and in the browser: on the server, the state the session middleware put in the
 * request context (`{ bridge: res.locals.bridge }` in server.ts); in the browser, the `session` signal, which says what
 * the server said until the page's client knows.
 */
export function whoIsSignedIn(): () => SessionState {
	const fromServer = (inject(REQUEST_CONTEXT, { optional: true }) as { bridge?: { session: SessionState } } | null)?.bridge?.session;
	return () => fromServer ?? session();
}
