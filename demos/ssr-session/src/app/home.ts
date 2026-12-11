import { Component, computed } from '@angular/core';
import { RouterLink } from '@angular/router';
import { whoIsSignedIn } from './who';

@Component({
	selector: 'app-home',
	imports: [RouterLink],
	template: `
		<h1>Server sign-in session demo</h1>
		@if (email(); as email) {
			<p data-testid="home-who">Signed in as {{ email }}</p>
		} @else {
			<p data-testid="home-who">Signed out. <a routerLink="/auth/sign-in">Sign in</a></p>
		}
	`,
})
export class Home {
	private readonly who = whoIsSignedIn();
	protected readonly email = computed(() => {
		const state = this.who();
		return state.status === 'signed-in' ? state.user.email : null;
	});
}
