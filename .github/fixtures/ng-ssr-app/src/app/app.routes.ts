// The README's src/app/app.routes.ts: BridgeAuthRoutes under /auth, then the app's own pages (the smoke test's).
import type { Routes } from '@angular/router';
import { BridgeAuthRoutes } from '@nebulr-group/bridge-angular';
import { Account } from './account';
import { Home } from './home';

export const routes: Routes = [
	{ path: 'auth', children: BridgeAuthRoutes },
	{ path: '', component: Home },
	{ path: 'account', component: Account },
];
