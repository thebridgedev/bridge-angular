import { Component } from '@angular/core';

/** Only reachable while the `beta-reports` flag is on (see the rules in app.config.ts). */
@Component({ selector: 'demo-reports', template: `<h1>Beta reports</h1>` })
export class Reports {}
