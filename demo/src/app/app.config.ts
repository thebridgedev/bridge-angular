import { provideZonelessChangeDetection, type ApplicationConfig } from '@angular/core';
import { provideRouter } from '@angular/router';
import { provideBridge } from '@nebulr-group/bridge-angular';
import { environment } from '../environments/environment';
import { routes } from './app.routes';

export const appConfig: ApplicationConfig = {
	providers: [
		provideZonelessChangeDetection(),
		provideRouter(routes),
		// Every page needs a signed-in person except the home page; /reports also needs the `beta-reports` flag.
		provideBridge({
			issuer: environment.bridgeIssuer,
			rules: [
				{ match: '/', public: true },
				{ match: '/reports', featureFlag: 'beta-reports', redirectTo: '/' },
			],
		}),
	],
};
