// The README's src/app/app.ts: <bridge-bootstrap> around the router outlet. The smoke test's own piece: the page says
// when it is ready, as in Bridge's own demo (the smoke test waits for html[data-ready], never for a time).
import { Component, inject } from '@angular/core';
import { NavigationEnd, NavigationStart, Router, RouterOutlet } from '@angular/router';
import { BridgeBootstrap } from '@nebulr-group/bridge-angular';

@Component({
	selector: 'app-root',
	imports: [RouterOutlet, BridgeBootstrap],
	template: `<bridge-bootstrap><main><router-outlet /></main></bridge-bootstrap>`,
})
export class App {
	constructor() {
		inject(Router).events.subscribe((event) => {
			if (event instanceof NavigationStart) document.documentElement.removeAttribute('data-ready');
			if (event instanceof NavigationEnd) document.documentElement.setAttribute('data-ready', location.pathname);
		});
	}
}
