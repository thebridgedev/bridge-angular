import { HttpClient } from '@angular/common/http';
import { Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { logout } from '@nebulr-group/bridge-angular';
import { catchError, map, of } from 'rxjs';
import { whoIsSignedIn } from './who';

/**
 * A protected page: the server sends a signed-out visitor to sign in before it renders, and renders it for the person
 * with their email on the first load. The call to the app's own API runs during the server render with the session's
 * bearer (the interceptor), and again in the browser with the cookies.
 */
@Component({
	selector: 'app-account',
	template: `
		<h1>Account</h1>
		<p data-testid="account-email">Signed in as {{ email() }}</p>
		<p data-testid="account-workspace">Workspace: {{ workspace() }}</p>
		<p data-testid="api">{{ api() }}</p>
		<button type="button" data-testid="sign-out" (click)="signOut()">Sign out</button>
	`,
})
export class Account {
	private readonly who = whoIsSignedIn();
	protected readonly email = computed(() => {
		const state = this.who();
		return state.status === 'signed-in' ? state.user.email : '';
	});
	protected readonly workspace = computed(() => {
		const state = this.who();
		return state.status === 'signed-in' ? (state.workspace?.id ?? '') : '';
	});
	protected readonly api = toSignal(
		inject(HttpClient)
			.get<{ email: string | null }>('/api/me')
			.pipe(
				map((answer) => `API: ${answer.email ?? ''}`),
				catchError(() => of('API: refused')),
			),
		{ initialValue: '' },
	);

	protected signOut(): void {
		void logout();
	}
}
