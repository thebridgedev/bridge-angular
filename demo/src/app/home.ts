import { Component } from '@angular/core';
import { FeatureFlag, ProfileName, QuotaBanner, signedIn } from '@nebulr-group/bridge-angular';

@Component({
	selector: 'demo-home',
	imports: [FeatureFlag, ProfileName, QuotaBanner],
	template: `
		@if (signedIn()) {
			<h1>Hello, <bridge-profile-name /></h1>
			<bridge-quota-banner metric="projects" />
			<bridge-feature-flag key="beta-reports">
				<p><a href="/reports">Beta reports</a> are on for your workspace.</p>
			</bridge-feature-flag>
		} @else {
			<h1>The Bridge for Angular</h1>
			<p><a href="/auth/sign-in">Sign in</a> or <a href="/auth/sign-up">create an account</a>.</p>
		}
	`,
})
export class Home {
	protected readonly signedIn = signedIn;
}
