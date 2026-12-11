import type { Routes } from '@angular/router';
import { BridgeAuthRoutes, BridgeBillingRoutes } from '@nebulr-group/bridge-angular';
import { Home } from './home';

export const routes: Routes = [
	{ path: '', component: Home },
	{ path: 'auth', children: BridgeAuthRoutes },
	{ path: 'subscription', children: BridgeBillingRoutes },
	{ path: 'account', loadComponent: () => import('./account/account').then((m) => m.Account) },
];
