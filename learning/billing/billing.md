# Billing

The package shows your plans, sends people to Stripe's checkout, brings them back, opens the billing portal, and tells them about trials, failed payments and plan limits. Bridge keeps the subscription; your app never handles a card.

Who may change the plan is a flag, `bridge-billing-manage`. Whether the workspace may use the app at all is a flag too, `bridge-app-active`: while it is off, signed-in people are sent to the plan page (the paywall). The billing facts (plan name, trial end, usage) are for showing only, never for gating: gate a feature on a flag whose rule names the plan feature (see [Flags and route guards](../flags/flags.md)).

## The billing pages

```ts
// src/app/app.routes.ts
import type { Routes } from '@angular/router';
import { BridgeAuthRoutes, BridgeBillingRoutes } from '@nebulr-group/bridge-angular';

export const routes: Routes = [
  { path: 'auth', children: BridgeAuthRoutes },
  { path: 'subscription', children: BridgeBillingRoutes },
  // your own pages
];
```

| Page | What it does |
|---|---|
| `/subscription` | The current plan, the billing portal button, and changing plan |
| `/subscription/plan` | Picking a plan to start: the paywall page. Once a plan is active, the person goes back to where they were |
| `/subscription/error` | Where a failed checkout lands |
| `/subscription/success` | Where checkouts of earlier versions returned. It goes on to `/subscription`, so old links keep working |

The pages load on first visit, in a chunk of their own. Their options go in the route's `data`:

```ts
{
  path: 'subscription',
  children: BridgeBillingRoutes,
  data: { back: '/dashboard', appName: 'Acme', invoices: false },
}
```

| Option | Default | What it does |
|---|---|---|
| `back` | `billing.back`, else `'/'` | Where the "Back" link goes, or `false` for no link |
| `checkoutNotice` | `true` | Confirm and announce a return from checkout. `false` leaves it to your own `CheckoutNotice` |
| `invoices` | `true` | The invoices on the subscription page |
| `billingDetails` | `true` | The billing details (the buyer on invoices) on the subscription page |
| `addCard` | `true` | "Add a card" while the workspace waits for a card |
| `appName` | `'the app'` | Your app's name, where the billing details say who sends invoices |
| `addons` | `true` | The add-ons the app sells, with Add and Remove |
| `usage` | `true` | This period's usage of each metric the plan counts |
| `usageLabels` | none | The metrics' names on the usage card, by key |
| `nextInvoice` | `true` | What the next invoice comes to so far |

Every page has a "Back" link to your app, to `/` unless you say otherwise: `billing: { back: '/dashboard' }` in `provideBridge`, or `billing: { back: false }` for none (or `data: { back: '/dashboard' }` on the route).

Move the pages with `billing: { base: '/billing' }` (and mount `BridgeBillingRoutes` at `path: 'billing'`), move the paywall with `billing: { paywall: '/welcome' }`, or turn it off with `billing: { paywall: false }`. To build one of the pages yourself, put your own route for it before the `subscription` route, as on the [sign-in pages](../sign-in/sign-in.md#using-the-forms-on-your-own-pages), and place the pieces below on it.

### What the subscription page shows while a plan changes

The current-plan box says what is on its way, and keeps saying it until it happens:

- **A downgrade** waits for the end of the period: "Pro until 24 Dec 2026, then Free", with a "Keep Pro" button that takes the change back. The Free card says when it starts.
- **An upgrade** waits for its payment: "Upgrading to Mega… confirming your payment" with a spinner, until the payment is confirmed (then "You're on Mega now"). If the bank needs the payer to confirm, or the payment fails, it says so and gives one button, "Confirm payment" or "Update card".

None of this is a message that goes away. `<bridge-current-plan>` is the box, if you build the page yourself.

### Usage on the subscription page

Under the current plan, a **Usage** card shows this period's use of each metric the plan counts, live as usage is reported: "4 of 3 included" with a bar and "1 extra · $1.00 on the next invoice" for a metered metric, "4 of 5" for a hard limit. Nothing shows when the plan counts nothing. Each metric shows by the name you gave it in Bridge (`bridge metric set qr_codes --name "QR codes"`); `data: { usageLabels: { qr_codes: 'QR codes' } }` on the route names it in your app's own words instead, and a metric without a name shows its key as words, or leave the card off with `data: { usage: false }`. `<bridge-current-usage [labels]="…" />` is the card, if you build the page yourself.

Under it, a **Next invoice** card shows what the next invoice comes to so far: "Next invoice on Jan 8, 2027: about €24.05 so far, excl. tax", with the plan, each add-on, each metered extra ("2 extra × €1.00") and the deal discount at the prices Billing charges, and the total (with tax when Billing knows the rate for the buyer's country). An extra nothing prices says "Not billed" (a hard limit) or "No price set". It moves with the usage. `data: { nextInvoice: false }` on the route leaves it off.

## Checkout

Choosing a paid plan without a card on file sends the person to Stripe's checkout. The package tells Bridge to bring them back to your subscription page (`/subscription`, or your `billing.base`). Bridge accepts that only on one of the app's registered browser addresses, which any app already has since its pages call Bridge from there. When they come back, `<bridge-checkout-notice>` (on the subscription page already) confirms the checkout with Bridge once, shows "You're on Pro now" (the same banner the Free plan gives), and clears the checkout details from the address. Put it on any page your checkout returns to.

A return address set in the dashboard under Subscription Control overrides the package's.

If the checkout cannot start because of how the app is set up (the page's address is not a registered browser address, or Bridge was told no return address), the person sees "Changing the plan is not available right now. Please try again later or contact support.", and you get the exact words with the fix in the browser console (`[bridge] The checkout could not start. …`) and in the app's log in the dashboard.

## The pieces

| Component | Element | Shows |
|---|---|---|
| `PlanPicker` | `<bridge-plan-picker>` | The plans on offer, with prices per interval and the current plan marked. Choosing needs `bridge-billing-manage`; others see who to ask |
| `BillingPortalButton` | `<bridge-billing-portal-button>` | Opens Stripe's billing portal. Shown only with `bridge-billing-manage` |
| `SubscriptionStatus` | `<bridge-subscription-status>` | The plan's name and its status |
| `CurrentPlan` | `<bridge-current-plan>` | The current-plan box: the plan, its renewal or end, and a downgrade or upgrade on its way |
| `CurrentUsage` | `<bridge-current-usage>` | This period's use of each metric the plan counts, with what is included and what the extra costs on the next invoice |
| `NextInvoice` | `<bridge-next-invoice>` | What the next invoice comes to so far: plan, add-ons, metered extras, deal discount, total and date; for people with `billing:read` |
| `BillingNotice` | `<bridge-billing-notice>` | The one notice worth showing now: blocked, payment due, needs a plan, trial ending, ending, or a change waiting. `mode="hard"` covers the page while the workspace is locked for payment |
| `QuotaBanner` | `<bridge-quota-banner>` | A limit nearing (from 80%) or reached, for one metric (`<bridge-quota-banner metric="tickets" />`); a metered limit shows its overage |
| `QuotaGate` | `<bridge-quota-gate>` | Disables the actions inside once a metric is at its hard limit, with an upgrade line beside them |
| `CheckoutNotice` | `<bridge-checkout-notice>` | The outcome of a checkout the person came back from |

`billing`, `plans` and `usage` are the signals behind them, as `{ value, loading, error }`.

### Your own display

`useQuota('tickets')` gives one metric's numbers, live: they move by themselves when usage or the plan changes. Make it in a component field, so it stops with the component.

```ts
import { Component } from '@angular/core';
import { useQuota } from '@nebulr-group/bridge-angular';

@Component({
  selector: 'app-ticket-count',
  template: `
    @if (tickets.loading) { … }
    @else if (tickets.unlimited) { Unlimited }
    @else { {{ tickets.used }} of {{ tickets.limit }} }
  `,
})
export class TicketCount {
  protected readonly tickets = useQuota('tickets');
}
```

It has `loading`, `unlimited`, `used`, `limit`, `remaining`, `warningLevel` (`approaching` from 80%, `critical` from 95%), `kind` (`counter` or `gauge`) and the whole `snapshot` (with `policy`, `hard` or `metered`). There is never a made-up 0: while loading the numbers are `null`. It also has `subscribe`, which gives `{ used, limit, ratio, state }`, or `null` while loading and for a metric without a limit.

Whether the plan has a feature is a flag: rule a flag `bridge:billing.entitlement.analytics eq true` and gate the page or the button with `<bridge-feature-flag>` or a route rule (see [Flags and route guards](../flags/flags.md)), never by reading the plan in the page.

```html
<bridge-quota-gate metric="tickets" [atLimit]="limit">
  <button type="button" (click)="createTicket()">New ticket</button>
</bridge-quota-gate>
<ng-template #limit let-quota>{{ quota.used }} of {{ quota.limit }} used. <a routerLink="/subscription">Upgrade</a></ng-template>
```

The gate disables what is inside with a `<fieldset disabled>`, so every button, input, select and textarea in it is disabled natively. Links are not form controls: put a link's action behind a button.

The gate and the banner show where the workspace stands; your server enforces the limit and refuses the write. They never disable on "not known yet", for a metric without a limit, or for a metered limit, which bills the overage instead of blocking.

## Plan limits

Bridge counts usage and enforces limits; your server counts it with a backend package (see [Your server](../server/server.md)). When your API refuses a request at a limit with a 402, call it through `bridgeFetch` and the upgrade dialog opens by itself:

```ts
import { bridgeFetch } from '@nebulr-group/bridge-angular';

const response = await bridgeFetch('/api/tickets', { method: 'POST' });
```

The dialog opens for a 402 that says a limit was reached (`{ code: 'QUOTA_EXCEEDED', metric, used, limit }`, or problem details of type `quota-exceeded`) or a plan feature is missing (`{ code: 'FEATURE_NOT_IN_PLAN', flag, feature }` from `@nebulr-group/bridge-nestjs`, or problem details of type `plan-required` with `entitlement`). Any other 402, such as a declined card, leaves it shut, and so does a 402 that came through a redirect or from a host other than your page, your `tokenOrigins` or Bridge. A link in the refusal is followed only when it is a path on your site. Run your own code for each refused limit with `onBridgeQuotaExceeded((refusal) => …)`. Open the dialog yourself with `openUpgrade({ kind: 'feature', entitlement })`, replace it with `billing: { upgradeDialog: MyDialog }` (a standalone component with the inputs `request`, `upgradeHref`, `canUpgrade` and `onclose`, as in `UpgradeDialogProps`), or turn it off with `false`.

`bridgeFetch` adds the person's token and refreshes it once after a 401. It sends the token only to your page's own origin, Bridge, and the origins you list:

```ts
provideBridge({ issuer: environment.bridgeIssuer, tokenOrigins: ['https://api.example.com'] });
```

`bridgeFetch` is a plain `fetch`. Angular's `HttpClient` does not go through it, so call your API with `bridgeFetch` where you want the token and the upgrade dialog.

## A workspace locked for payment

When the payment provider has given up collecting, the workspace is locked: people can read, nothing can be changed. `<bridge-billing-notice />` shows it to every person, not only the owner, and `<bridge-billing-notice mode="hard" />` covers the page with a blocking screen that the owner can leave through the billing page. `billingGate` is the lock as a signal, `{ locked, severity, noticeState, recoveryUrl }`, and `billingLocked` is its yes or no. It is read when the page starts and again when Bridge says billing access changed. When your API refuses a change with the lock's 402 (`BILLING_GATE_ENGAGED`) through `bridgeFetch`, the lock shows at once and the upgrade dialog stays shut: a locked workspace needs to pay, not to pick a plan.

To run code when a metric's numbers change, use the client: `getBridge().handle({ 'quota.updated': (update) => … })` runs once for each metric whose numbers changed, and returns how to stop.
