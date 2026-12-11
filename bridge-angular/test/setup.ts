import '@angular/compiler';
import { setupTestBed } from '@analogjs/vitest-angular/setup-testbed';
import { loadAllCopy } from '../internal/core/src/messages.testing';

// Zoneless, as a new Angular app is.
setupTestBed({ zoneless: true });
// What provideBridge() loads before the app shows: every language's copy, at once here.
loadAllCopy();
