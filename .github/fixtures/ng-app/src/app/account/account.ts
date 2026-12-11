import { Component } from '@angular/core';
import { FeatureFlag, ProfileName, SignOutButton } from '@nebulr-group/bridge-angular';

@Component({
	selector: 'app-account',
	imports: [FeatureFlag, ProfileName, SignOutButton],
	template: `
		<h1 data-testid="account">Signed in as <bridge-profile-name /></h1>
		<bridge-feature-flag key="beta-reports">
			<p>Beta reports</p>
		</bridge-feature-flag>
		<bridge-sign-out-button />
	`,
})
export class Account {}
