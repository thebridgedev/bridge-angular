import { provideHttpClient, withFetch } from '@angular/common/http';
import { provideZonelessChangeDetection, type ApplicationConfig } from '@angular/core';
import { provideClientHydration, withEventReplay } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { provideBridge } from '@nebulr-group/bridge-angular';
import { environment } from '../environments/environment';
import { routes } from './app.routes';

// The same rules decide a page on the server (before it renders) and in the browser (on every navigation).
export const appConfig: ApplicationConfig = {
	providers: [
		provideZonelessChangeDetection(),
		provideRouter(routes),
		provideClientHydration(withEventReplay()),
		provideHttpClient(withFetch()),
		provideBridge({ issuer: environment.bridgeIssuer, rules: [{ match: '/', public: true }], ...(environment.hosted ? { hosted: {} } : {}) }),
	],
};
