import { Component } from '@angular/core';
import { RouterLink, RouterOutlet } from '@angular/router';
import { BridgeBootstrap } from '@nebulr-group/bridge-angular';

@Component({
	selector: 'app-root',
	imports: [RouterOutlet, RouterLink, BridgeBootstrap],
	template: `
		<bridge-bootstrap>
			<nav><a routerLink="/">Home</a><a routerLink="/account" data-testid="to-account">Account</a></nav>
			<main><router-outlet /></main>
		</bridge-bootstrap>
	`,
})
export class App {}
