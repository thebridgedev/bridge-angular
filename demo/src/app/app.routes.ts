import type { Routes } from '@angular/router';
import { BridgeAuthRoutes, BridgeBillingRoutes } from '@nebulr-group/bridge-angular';

export const routes: Routes = [
	// Every page loads on first visit, so the app's first bundle holds only the shell (Angular's 500 kB budget).
	{ path: '', loadComponent: () => import('./home').then((m) => m.Home) },
	{ path: 'auth', children: BridgeAuthRoutes },
	{ path: 'subscription', children: BridgeBillingRoutes },
	{ path: 'reports', loadComponent: () => import('./reports').then((m) => m.Reports) },
];
