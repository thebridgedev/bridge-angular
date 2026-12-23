# Sign-in pages

`{ path: 'auth', children: BridgeAuthRoutes }` in your routes serves every page a person signs in, signs up or recovers a password on. The package owns the list, so no page an email links to can be missing: an app that signs people in on its own pages adds this one route, and nothing else, for Bridge's emails. The pages load on first visit, in a chunk of their own.

| Page | What it does |
|---|---|
| `/auth/sign-in` | Email and password, a sign-in link by email or a passkey when your app offers them, then the workspace choice when the person belongs to several |
| `/auth/sign-up` | Email, password and name. Bridge emails a link to prove the address; nothing is made before that |
| `/auth/verify-email` | Where the sign-up link lands: it finishes the sign-up and signs the person in |
| `/auth/forgot-password` | Asks for a reset link |
| `/auth/set-password` | Where the reset link lands: sets a new password, then goes on to sign-in |
| `/auth/invite` | Where an invite link lands: shows the workspace, then signs the person up or in and accepts the invite |
| `/auth/workspaces` | Switches workspace while signed in |
| `/auth/magic-link` | Where a sign-in link lands: signs the person in on the device that asked for it |
| `/auth/passkey-setup` | Where a passkey setup link lands: makes a passkey on the device that asked for it, then signs the person in |
| `/auth/handoff` | Hand-off mode only: signs in for a program on the person's machine |
| `/auth/profile` | The signed-in person's own profile (`<bridge-my-profile>`): their details, and Security settings with two-step verification, passkeys and changing (or setting) the password. Signed out, it signs them in first and comes back. An app with its own profile page keeps it (put `{ path: 'auth/profile', component: YourProfilePage }` before the `auth` route, or link to yours) |

An unknown page under `/auth` falls through to your app's own `**` route.

## What people see

- **A wrong email or password** says "Invalid email or password." whether or not the address has an account. Sign-up and password recovery also answer the same way for both, so the pages never reveal who has an account.
- **The workspace choice** appears after the password when the person belongs to several workspaces. Pick one and they are in.
- **The sign-up link** finishes the sign-up only in the browser that started it. Opened on another device, it says to open it where they signed up, and the link still works there.
- **A sign-in link** ("Email me a sign-in link") works once, for 15 minutes, and only in the browser that asked for it. Opened on another device, it says to open it where they asked, and the link still works there. The page answers the same whether or not the address has an account.
- **Setting a new password** signs nobody in and ends every session of the account, so the page sends the person to sign in with the new password.
- **When Bridge ends a session** (a password reset elsewhere, or removal from the workspace), the person is sent to sign in again with a short note saying why.

## Email links

Bridge's emails link to your email-links address with the token in the fragment: `https://app.example.com/auth#bridge=verify-email&token=…`. The fragment never reaches a server log or a `Referer` header. `provideBridge` sends the browser to the matching page, and that page takes the token and clears it from the address bar.

The page a link opens shows one button ("Confirm my email", "Sign in", "Set new password", "Accept invite"): nothing is used up until it is pressed, so a mail scanner that opens the link first spoils nothing. A link works once; a used or expired one says so, with a way to get a new one.

**Where a link opens** is decided by your app's settings in Bridge, never by the package:

- A sign-up, sign-in link or password reset started on one of your sites opens on that site's email-links address, so the person comes back where they started.
- Every other email (an invite, a passkey setup link, a payment that failed, and the ones above when no site is known) opens on your app's first email-links address. With the "Your app" settings, that follows where your users sign in: on Bridge's pages, Bridge's sign-in page for your app; in your app, your email-links address, or your main address with its sign-in path when you listed none.
- An admin's "copy reset link" in the dashboard opens on the same address, lasts one hour and is recorded in the app's log.

So the one thing an app on its own pages must do is list `https://<your site>/auth` (where `BridgeAuthRoutes` is mounted) as an email-links address. The pages each link opens: `verify-email` (sign-up), `magic-link` (sign-in link), `set-password` (password reset, and a paused or locked account), `passkey-setup`, `invite` (an invite or a new owner's welcome).

## Sign-in links

Switch sign-in links on in your app's sign-in settings in Bridge. The sign-in form then shows "Email me a sign-in link" under the password fields, or on its own when your app offers no passwords. The person types their email and gets a link; it lands on `/auth/magic-link`, which signs them in.

Each link works once, for 15 minutes, and only in the browser that asked for it: the SDK keeps a one-time key (a PKCE verifier) for it until the link is opened, at most 15 minutes. With `storage: 'memory'`, that key alone waits in `localStorage`, so the link can open in a new tab; the session stays in memory. A link opened in another browser is refused, and still works in the right one. Asking again sends a new link; only the newest one works in this browser.

Headless:

```ts
await getBridge().magicLink.start(email);              // always the same answer
const step = await getBridge().magicLink.finish(token); // on /auth/magic-link
```

## Passkeys

Switch passkeys on in your app's sign-in settings in Bridge, and list every page address people sign in from among your app's browser addresses: a passkey belongs to your domain, and Bridge accepts a ceremony only from an address you listed. One passkey works on every listed address of the same domain (`app.example.com` and `www.example.com`); `localhost` works for development.

The sign-in form then shows "Sign in with a passkey", and its email field offers the person's passkeys in the browser's autofill list where the browser supports it, so one tap signs them in. The button stays for a phone (by QR code) or a security key. Every passkey asks for the person's fingerprint, face, PIN or screen lock, and works without typing an address. A person who typed their address first signs in only with that address's passkey.

A person without a passkey signs in another way and is then offered one. The sign-in form has no link to set one up by email (since TBP-1054); an app that wants one can still ask for it headless (`passkeys.setupLink.request`, below): the link lands on `/auth/passkey-setup`, works once, for 24 hours, and only in the browser that asked for it. With `storage: 'memory'`, its one-time key alone waits in `localStorage`, as long as the link works.

Signed in, `<bridge-passkey-manager />` lists the person's passkeys (name, added, last used, whether it syncs to their other devices), adds one from this device and removes one. Adding or removing needs a recent sign-in; otherwise it asks the person to sign in again. The last way to sign in cannot be removed.

```ts
import { Component } from '@angular/core';
import { PasskeyManager } from '@nebulr-group/bridge-angular/profile';

@Component({
  selector: 'app-security',
  imports: [PasskeyManager],
  template: `<bridge-passkey-manager />`,
})
export class SecurityPage {}
```

Headless:

```ts
const step = await getBridge().passkeys.signIn();               // or { email }, or { autofill: true }
await getBridge().passkeys.add('Work laptop');                  // signed in, recently
await getBridge().passkeys.setupLink.request(email);            // always the same answer
const next = await getBridge().passkeys.setupLink.finish(token); // on /auth/passkey-setup, after a click
```

A closed dialog fails with `cancelled`; a browser without passkeys with `not-supported`; a passkey your app does not know with `wrong-credentials` (code `unknown_passkey`).

## Confirming it is you

Some actions want a recent sign-in: making a key, changing sign-in settings, removing a workspace. When one is called later, Bridge refuses it with `reauthenticate`. Do not send the person to sign in again: wrap the action in `withRecheck`.

```ts
import { withRecheck } from '@nebulr-group/bridge-angular';

await withRecheck(() => createKey(form)); // asks once if Bridge says so, then runs createKey again
```

The "Confirm it is you" dialog opens over the page, so a form the person was filling stays as it was. It is rendered by `<bridge-bootstrap>`, which your root component already has. It offers only the ways your app's sign-in options list: the person's password, one of their own passkeys, or a link sent to their address, which the dialog waits for. A wrong password, a paused sign-in (with the minutes to wait) and a locked account are said plainly.

`withRecheck` resolves with the action's answer. When the person cancels (the Cancel button or Escape), it rejects with `BridgeError` kind `cancelled` and the action is not run again. `confirmItIsYou()` opens the dialog on its own, and resolves once they confirmed, if you want to ask before the action.

A link sent to confirm it is you opens on the sign-in link page (`MagicLinkLanding`), which says "Confirmed. You can close this tab and go back." and signs nobody in.

## Invites

An invite's email lands on `/auth/invite`, which shows the workspace the invite is for and then:

- **A person with no account** chooses a password (and their name). The invite's link proved the address, so there is no email to wait for: they land signed in, in that workspace, with the role they were invited with.
- **A person with an account** signs in, and the invite is accepted on the way. With several workspaces, they may be asked which to open first; the invite then moves them into the new one.
- **Someone signed in already** sees "Join Acme" and accepts with one button.

An invite that no longer works says why: revoked or expired (ask for a new one), or used already (sign in). An invite sent to another address says so and offers to sign out, and a member already is told so and goes on. Invites last 30 days, and sending one again stops the old link working. Invites are sent from the [team panel](../team/team.md).

## The profile menu

One element puts the usual top-right corner in your header:

```ts
import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ProfileMenu } from '@nebulr-group/bridge-angular';

@Component({
  selector: 'app-header',
  imports: [RouterLink, ProfileMenu],
  template: `
    <header>
      <a routerLink="/">Acme</a>
      <bridge-profile-menu />
    </header>
  `,
})
export class Header {}
```

- **Signed out** it shows **Sign in** and **Sign up**.
- **Signed in** it shows the person's initials and name. A click opens their name and email, then **Profile**, **Security**, **Team**, **Subscription** and **Sign out**.
- **Team** shows only to people who may manage the team (the standard flag `bridge-team-manage`), **Subscription** only to people who may manage billing (`bridge-billing-manage`). Like every gate in Bridge these are flags: the menu never reads a role or the plan. An app with no billing has the billing flag off, so the row is not there.
- **Two or more workspaces**: a row with the current workspace and **Switch** opens the list inside the menu; a click moves every tab to that workspace.
- **On a phone** (below 480px) it shows the initials only and opens as a sheet from the bottom.
- **The keyboard** works as in any menu: Enter, Space or the arrows open it, the arrows, Home and End move, Escape closes it and puts focus back on the button, Tab leaves. A click outside closes it.

Each row opens the package's own page, so a bare `<bridge-profile-menu />` works with no setup: `/auth/profile`, `/auth/security` and `/auth/team` from `BridgeAuthRoutes`, `/subscription` from `BridgeBillingRoutes` (under your `auth.base` and `billing.base`). Sign out is `<bridge-sign-out-button>` (below).

## Customise the profile menu

![A customised profile menu: renamed rows, Security and Help centre as the app's own rows, purple through the tokens](https://raw.githubusercontent.com/thebridgedev/bridge-svelte/main/learning/sign-in/profile-menu-custom.png)

The menu above is this code:

```ts
import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { type BridgeMessages } from '@nebulr-group/bridge-angular';
import { ProfileMenu } from '@nebulr-group/bridge-angular';

@Component({
  selector: 'app-account',
  imports: [RouterLink, ProfileMenu],
  template: `
    <div class="acme-account">
      <bridge-profile-menu [teamHref]="false" [securityHref]="null" [messages]="words" [items]="rows" />
    </div>
    <ng-template #rows>
      <a routerLink="/settings/security" role="menuitem" tabindex="-1" data-bridge-profile-menu-item>Security</a>
      <a routerLink="/help" role="menuitem" tabindex="-1" data-bridge-profile-menu-item>Help centre</a>
    </ng-template>
  `,
  styles: `
    .acme-account {
      --bridge-primary: #7c3aed;
      --bridge-card-radius: 4px;
    }
  `,
})
export class Account {
  protected readonly words: BridgeMessages = {
    'profileMenu.profile': 'My account',
    'profileMenu.subscription': 'Plan and invoices',
  };
}
```

**Your own pages.** Give a row your own address and it opens that instead: `profileHref`, `securityHref`, `teamHref`, `subscriptionHref`, and signed out `signInHref`, `signUpHref`.

```html
<bridge-profile-menu profileHref="/settings/profile" subscriptionHref="/billing" />
```

**Hide a row.** `null` or `false` leaves it out:

```html
<bridge-profile-menu [teamHref]="false" [subscriptionHref]="false" />  <!-- Profile, Security, Sign out -->
<bridge-profile-menu [signUpHref]="false" />                           <!-- signed out: Sign in only -->
<bridge-profile-menu [workspaces]="false" />                           <!-- no workspace switch -->
```

Team and Subscription also follow their flags. To show them on another flag, name it: `teamFlag="team-admin"`, `subscriptionFlag="billing-view"`. Change who sees a row in Bridge (the flag's rule), not in the code.

**Add your own rows.** The `items` input takes an `<ng-template>`, shown between the built-in rows and Sign out. Give each row `role="menuitem"`, `tabindex="-1"` and `data-bridge-profile-menu-item`, so it looks like the others and the arrow keys reach it. Gate a row the usual way, with a flag:

```html
<bridge-profile-menu [items]="rows" />
<ng-template #rows>
  <a routerLink="/settings/notifications" role="menuitem" tabindex="-1" data-bridge-profile-menu-item>Notifications</a>
  <bridge-feature-flag key="reports">
    <a routerLink="/reports" role="menuitem" tabindex="-1" data-bridge-profile-menu-item>Reports</a>
  </bridge-feature-flag>
</ng-template>
```

(The component imports `RouterLink`, `ProfileMenu` and `FeatureFlag`.)

**Put the rows in another order.** The built-in rows keep their order (Profile, Security, Team, Subscription). For another one, hide the rows you want to move and add them back in `items` where you want them, as the Security row in the example above.

**Change the header.** The `header` input takes an `<ng-template>` that replaces the name and email at the top of the menu.

**Change the words.** Every text is a message key, in 12 languages; set your own with `[messages]` on the menu, or once for the whole app in `provideBridge({ messages })`:

| Key | English |
|---|---|
| `profileMenu.profile`, `profileMenu.security`, `profileMenu.team`, `profileMenu.subscription` | Profile, Security, Team, Subscription |
| `profileMenu.signIn`, `profileMenu.signUp` | Sign in, Sign up |
| `profileMenu.switch`, `profileMenu.switchWorkspace` | Switch, Switch workspace |
| `profileMenu.open` | {name}, account menu (what a screen reader says on the button) |
| `action.signOut` | Sign out |

**Change the look.** The menu is drawn with the `--bridge-*` tokens, so it follows your [theme](../theming/theming.md): `--bridge-primary` (the initials), `--bridge-bg`, `--bridge-foreground`, `--bridge-border`, `--bridge-muted`, `--bridge-muted-bg` (hover), `--bridge-card-radius` and `--bridge-card-shadow` (the open menu), `--bridge-overlay` (behind the phone sheet). Set them on `:root`, or on a wrapper to change only the menu. A dark theme is the same tokens with dark values. For more, `class` and `style` go on the menu, and every part has a `data-bridge-profile-menu-*` attribute your CSS can target. Write these rules in your global `src/styles.css`: Angular scopes a component's own `styles` to that component's elements, so they do not reach the menu's parts. CSS outside a layer always wins over Bridge's:

```css
/* src/styles.css */
[data-bridge-profile-avatar] { border-radius: 6px; }          /* square initials */
[data-bridge-profile-menu-list] { min-width: 20rem; }
```

`[sheet]="false"` keeps the dropdown on a phone, `[sheet]="true"` always opens the sheet. `[(open)]` opens or closes it from your code.

**Build your own menu.** For something completely different, the menu is made of pieces you can use yourself:

```ts
import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { canManageBilling, me, ProfileName, SignOutButton, workspace, workspaces } from '@nebulr-group/bridge-angular';

@Component({
  selector: 'app-my-menu',
  imports: [RouterLink, ProfileName, SignOutButton],
  template: `
    <details class="my-menu">
      <summary><bridge-profile-name /></summary>
      <p>{{ me().value?.email }} · {{ workspace()?.name }}</p>
      @if ((workspaces().value?.length ?? 0) > 1) {
        <a routerLink="/auth/workspaces">Switch workspace</a>
      }
      <a routerLink="/auth/profile">Profile</a>
      @if (mayManageBilling()) {
        <a routerLink="/subscription">Subscription</a>
      }
      <bridge-sign-out-button />
    </details>
  `,
})
export class MyMenu {
  protected readonly me = me;
  protected readonly workspace = workspace;
  protected readonly workspaces = workspaces;
  protected readonly mayManageBilling = canManageBilling();
}
```

`me` is the person (name, email), `workspace` the current workspace and `workspaces` all of theirs, `canManageBilling()` and `canManageTeam()` the standard flags (each of these is an Angular signal, so you read it by calling it), `<bridge-sign-out-button>` the sign-out (below), `<bridge-workspace-chooser>` the workspace list.

## Signing out and switching workspace

`<bridge-profile-menu>` does both. To place them yourself:

```ts
import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ProfileName, SignOutButton, workspace } from '@nebulr-group/bridge-angular';

@Component({
  selector: 'app-account-bar',
  imports: [RouterLink, ProfileName, SignOutButton],
  template: `
    <a routerLink="/auth/workspaces">{{ workspace()?.name }}</a>
    <bridge-profile-name />
    <bridge-sign-out-button />
  `,
})
export class AccountBar {
  protected readonly workspace = workspace;
}
```

Signing out ends the session here, in every open tab, and at Bridge, so a copied token stops working. Then the person goes where you choose:

```html
<bridge-sign-out-button />                         <!-- where the app's settings on Bridge say, else the app's own sign-in page -->
<bridge-sign-out-button redirectTo="/goodbye" />   <!-- another page of the app -->
<bridge-sign-out-button [silent]="true" />         <!-- stay here: signed out, no page reload, show your own signed-out view -->
```

With nothing set, the person goes where the app's settings on Bridge say: the sign-out address listed among the app's addresses (an address with the "sign-out" use), or Bridge's sign-in page when the app's users sign in on Bridge's pages; otherwise the app's own sign-in page (`auth.afterSignOut`, `/auth/sign-in`). Changing it in the dashboard needs no change in the code.

`redirectTo` is only ever a path on the page's own address, or an address on one of the app's browser origins as Bridge lists them (the addresses with the "browser-origin" use, read from Bridge: no list to keep in the code). Any other address is refused and the default is used, so a link can never sign somebody out and send them to another site. In your own code, `logout({ redirectTo, silent })` does the same; the `signed-out` event reaches everything that listens in every case. Switching workspace moves every tab to the new workspace; flag results, billing and the team panel follow.

## Using the forms on your own pages

Each page is also a component you can place anywhere: `SignInForm`, `SignUpForm`, `VerifyEmail`, `ForgotPassword`, `SetPassword`, `InviteLanding` and `WorkspaceChooser` (`<bridge-sign-in-form>`, `<bridge-sign-up-form>`, `<bridge-verify-email>`, `<bridge-forgot-password>`, `<bridge-set-password>`, `<bridge-invite-landing>`, `<bridge-workspace-chooser>`). To own one page, put your own route for it before the `auth` route; Angular takes the first route that matches, and the other pages keep working. For example, your own sign-in page with your own words:

```ts
// src/app/app.routes.ts
export const routes: Routes = [
  { path: 'auth/sign-in', component: SignInPage },   // before BridgeAuthRoutes, so it wins
  { path: 'auth', children: BridgeAuthRoutes },
];
```

```ts
// src/app/sign-in-page.ts
import { Component } from '@angular/core';
import { SignInForm } from '@nebulr-group/bridge-angular/auth';

@Component({
  selector: 'app-sign-in-page',
  imports: [SignInForm],
  template: `
    <h1>Welcome back</h1>
    <bridge-sign-in-form [heading]="null" />
  `,
})
export class SignInPage {}
```

`SignInForm` goes to the page the person came from after signing in (else `auth.afterSignIn`), or calls `onSignIn` if you pass it (a function input: `[onSignIn]="signedIn"`).

**The password strength meter.** `SignUpForm`, `SetPassword` and `VerifyEmail` show how strong a new password is under the field. Leave it out with `[passwordStrength]="false"`, or for every form at once, and on Bridge's hosted page, switch "Password strength meter" off under Authentication → Security in the dashboard. It is also a component of its own, `PasswordStrength` (`password`, and optionally `rules`, `userInputs`), for your own form:

```ts
import { Component, signal } from '@angular/core';
import { PasswordStrength } from '@nebulr-group/bridge-angular/auth';

@Component({
  selector: 'app-new-password',
  imports: [PasswordStrength],
  template: `
    <input type="password" autocomplete="new-password" [value]="password()" (input)="password.set($any($event.target).value)" />
    <bridge-password-strength [password]="password()" />
  `,
})
export class NewPassword {
  protected readonly password = signal('');
}
```

Every form takes `[messages]`, `class` and `style`, and a `headingSnippet` `<ng-template>` for a heading of your own (`WorkspaceChooser` has no heading). `SignInForm`, `SignUpForm`, `ForgotPassword` and `SetPassword` also take `heading` (`null` for none). See [Theming](../theming/theming.md) for the customisation rungs.

## Your own sign-in screens

The page's Bridge client is `getBridge()`, for screens you build yourself:

```ts
import { getBridge, errorMessage, translator } from '@nebulr-group/bridge-angular';

try {
  const step = await getBridge().signIn.start({ email, password });
  // A step that is not done is `workspace`, or `second_step` / `second_step_setup` when the workspace asks for a text-message code.
  if (!step.done && step.next === 'workspace') await step.choose(step.workspaces[0].id);
} catch (error) {
  this.message.set(errorMessage(error, translator()));
}
```

## Who is signed in

Each of these is an Angular signal (call it, in a template or a `computed`), and also keeps `subscribe`:

| Signal | Value |
|---|---|
| `session` | `{ status: 'loading' }`, `{ status: 'signed-out', reason }` or `{ status: 'signed-in', user, workspace }`; `workspace` is `{ id, standing, role, privileges }` or `null` |
| `signedIn` | `true` or `false` |
| `user` | `{ id, email, emailVerified }` or `null` |
| `workspace` | `{ id, name, logo, role, standing }` or `null` |
| `workspaces` | the person's workspaces, as `{ value, loading, error }` |
| `me` | the person's profile, as `{ value, loading, error }` |

`session()?.workspace?.role` and `.privileges` (on a signed-in session) are the signed-in person's role and privileges in that workspace, read from the access token (`role` is `null` and `privileges` empty when it names none). They are read again at every renewal and workspace switch and kept across a reload, so a change made in Bridge shows at the next token renewal (minutes), not at once. Every gate is best made a feature flag: the flag's rule says why (a privilege, a plan feature or a rollout), and the owner can change it in the dashboard without a code change. The role and privileges are for display and your own choices. On the page they are never a security check: your server must check again (with a flag or the server Actor's privileges). (The `workspace` signal's `role` comes from the person's list of workspaces and fills in once that has loaded.)

## Language

The pages ship in 12 languages: Danish, Dutch, English, Finnish, French, German, Italian, Norwegian, Polish, Portuguese, Spanish and Swedish. Set one for the app, and change any wording:

```ts
provideBridge({
  issuer: environment.bridgeIssuer,
  locale: 'de',
  messages: { 'login.submit': 'Anmelden' },
});
```

A form's own `[messages]` input changes wording on that form only, and `data: { messages }` on the `auth` route changes it on the sign-in pages only:

```ts
{ path: 'auth', children: BridgeAuthRoutes, data: { messages: { 'login.submit': 'Continue' } } }
```

## Social sign-in

The forms show a button for each social provider your app switched on in Bridge (Google, Microsoft, Apple, GitHub, LinkedIn, Facebook). How to set up each one, step by step: [Social sign-in](../social-sign-in/social-sign-in.md).
