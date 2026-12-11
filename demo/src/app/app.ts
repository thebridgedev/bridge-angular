import { Component } from '@angular/core';
import { RouterLink, RouterOutlet } from '@angular/router';
import { BridgeBootstrap, LiveStatusBadge } from '@nebulr-group/bridge-angular';
import { ProfileMenu } from '@nebulr-group/bridge-angular';

@Component({
	selector: 'app-root',
	imports: [RouterOutlet, RouterLink, BridgeBootstrap, LiveStatusBadge, ProfileMenu],
	template: `
		<bridge-bootstrap>
			<header class="demo-bar">
				<nav><a routerLink="/">Home</a><a routerLink="/subscription">Subscription</a></nav>
				<bridge-live-status-badge />
				<bridge-profile-menu />
			</header>
			<main><router-outlet /></main>
		</bridge-bootstrap>
	`,
})
export class App {}
