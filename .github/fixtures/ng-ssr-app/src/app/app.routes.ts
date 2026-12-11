import type { Routes } from '@angular/router';
import { BridgeAuthRoutes } from '@nebulr-group/bridge-angular';
import { Account } from './account';
import { Home } from './home';

export const routes: Routes = [
	{ path: '', component: Home },
	{ path: 'auth', children: BridgeAuthRoutes },
	{ path: 'account', component: Account },
];
