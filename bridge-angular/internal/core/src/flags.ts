/**
 * Reading flags in your own code. Every gate is a flag, and its rule says
 * why (a privilege, a plan feature or a rollout). A flag Bridge gave no result
 * for gives the fallback you pass, so gates fail closed.
 */
import type { FlagReason } from '@nebulr-group/bridge-auth-core';
import { inject } from '@angular/core';
import { Router, type CanActivateFn } from '@angular/router';
import { derived, get } from './store.js';
import { bridgeClient, getBridge, getConfig } from './client.js';
import { storeSignal, type BridgeSignal } from './signals.js';
import { flags } from './stores.js';

/** A flag's value as a signal (also a store): `reports()` in a template. */
export function flag<T = boolean>(key: string, fallback?: T): BridgeSignal<T> {
	const otherwise = (fallback ?? false) as T;
	return storeSignal(derived([bridgeClient, flags], ([client]) => (client === null ? otherwise : client.flags.get<T>(key, otherwise))));
}

/** Why a flag has its value, as a signal (also a store). */
export function flagReason(key: string): BridgeSignal<FlagReason | null> {
	return storeSignal(derived([bridgeClient, flags], ([client]) => (client === null ? null : client.flags.reason(key))));
}

/**
 * A flag's value for a component, read as properties that follow the flag (in a template or a `computed`):
 *
 * ```ts
 * readonly reports = useFlag('reports');
 * // template: @if (reports.value) { <app-reports /> }
 * ```
 */
export function useFlag<T = boolean>(key: string, fallback?: T): { readonly value: T; readonly reason: FlagReason | null } {
	const value = flag<T>(key, fallback);
	const why = flagReason(key);
	return {
		get value() {
			return value();
		},
		get reason() {
			return why();
		},
	};
}

/**
 * A route guard: the route opens only when the flag is on, else the person goes to `redirectTo`, or the navigation is
 * refused. The rules' `featureFlag` does the same for many routes at once.
 *
 * ```ts
 * { path: 'reports', component: Reports, canActivate: [requireFlag('reports', { redirectTo: '/' })] }
 * ```
 */
export function requireFlag(key: string, options: { redirectTo?: string } = {}): CanActivateFn {
	return async () => {
		const router = inject(Router);
		const client = getBridge();
		await client.ready.catch(() => undefined);
		if (get(client.flags.status) !== 'ready') await client.flags.load().catch(() => undefined);
		// A route decision: the app's hints alone, never the page's own (`setHints`).
		if (client.flags.forRoutes().enabled(key)) return true;
		if (options.redirectTo !== undefined) return router.parseUrl(options.redirectTo);
		return false;
	};
}

/** Whether the person may manage billing: the `billingManage` flag. */
export function canManageBilling(): BridgeSignal<boolean> {
	return storeSignal(derived([bridgeClient, flags], ([client]) => client !== null && client.flags.enabled(getConfig().flagKeys.billingManage)));
}

/** Whether the person may read the workspace's activity (its audit log): the `auditRead` flag. */
export function canReadActivity(): BridgeSignal<boolean> {
	return storeSignal(derived([bridgeClient, flags], ([client]) => client !== null && client.flags.enabled(getConfig().flagKeys.auditRead)));
}

/** Whether the person may manage the team: the `teamManage` flag. */
export function canManageTeam(): BridgeSignal<boolean> {
	return storeSignal(derived([bridgeClient, flags], ([client]) => client !== null && client.flags.enabled(getConfig().flagKeys.teamManage)));
}
