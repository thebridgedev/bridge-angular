import { RenderMode, type ServerRoute } from '@angular/ssr';

// Every page renders on the server, per request: the server knows who is signed in.
export const serverRoutes: ServerRoute[] = [{ path: '**', renderMode: RenderMode.Server }];
