# Your server

`@nebulr-group/bridge-angular` runs in the browser and has no server side, so it takes no app key. With Angular SSR it does nothing on the server: nothing is signed in there, and the browser's own first navigation runs the route guard.

To check the token each call to your API carries, read flag results for the caller and count usage against plan limits, use a backend package:

- **`@nebulr-group/bridge-nestjs`**, for a NestJS API;
- **auth-core's `createBridgeServer`** (`@nebulr-group/bridge-auth-core`), for any other Node server.

Both need your app's key and refuse to start without it. Make one with `bridge key create --name <name>` (its secret is shown once) and keep it in the server's secrets, never in an `environment.ts` file of the Angular app: that file ends up in the browser.

In the browser, call your API with `bridgeFetch`, which adds the person's token (see [Billing](../billing/billing.md#plan-limits)). An API on another host goes in `tokenOrigins`.
