import { Component, computed, inject, REQUEST_CONTEXT } from '@angular/core';
import { session, type SessionState } from '@nebulr-group/bridge-angular';

@Component({ selector: 'app-home', template: `<h1 data-testid="home">Home: {{ status() }}</h1>` })
export class Home {
	// On the server, who the session middleware found; in the browser, the session signal.
	private readonly fromServer = (inject(REQUEST_CONTEXT, { optional: true }) as { bridge?: { session: SessionState } } | null)?.bridge?.session;
	protected readonly status = computed(() => (this.fromServer ?? session()).status);
}
