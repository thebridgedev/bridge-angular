# bridge-angular demo

A small Angular 21 app on `@nebulr-group/bridge-angular`: the sign-in pages, the profile menu, a page behind a feature flag, a plan limit banner and the subscription pages.

1. Put your app's issuer in `src/environments/environment.ts` (from your app's settings in Bridge), and add `http://localhost:4200` as a browser address and `http://localhost:4200/auth` as its email-links address.
2. Build the package: `cd ../bridge-angular && npm run build`.
3. `npm install && npm start`, then open http://localhost:4200.
