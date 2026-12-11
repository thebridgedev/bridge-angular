import { provideZonelessChangeDetection, type ApplicationConfig } from '@angular/core';
import { provideRouter } from '@angular/router';
import { provideBridge } from '@nebulr-group/bridge-angular';
import { environment } from '../environments/environment';
import { routes } from './app.routes';

export const appConfig: ApplicationConfig = {
	providers: [provideZonelessChangeDetection(), provideRouter(routes), provideBridge({ issuer: environment.bridgeIssuer, rules: [{ match: '/', public: true }] })],
};
