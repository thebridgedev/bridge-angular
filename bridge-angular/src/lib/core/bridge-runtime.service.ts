/**
 * Bridge core runtime — Angular port of bridge-svelte's
 * `core/bridge-runtime.ts`.
 *
 * The realtime + reactive-identity wiring that every Bridge capability (auth,
 * flags, billing, ...) rides on top of. The realtime client, per-channel auth
 * scoping, the session.snapshot fanout and the billing-family event dispatch
 * are not flag-specific — mounting the runtime once lets any capability attach
 * onto the same RealtimeClient instance.
 *
 * Svelte mounts this from `<BridgeBootstrap />`'s onMount and drives token
 * changes via a `tokenStore` subscription. Here it's an injectable service:
 * `BridgeBootstrapService` calls `start()` during `APP_INITIALIZER`, and token
 * changes are driven by an Angular `effect()` over `AuthService.tokens`.
 *
 * What `start()` does (mirrors svelte verbatim, conceptually):
 *   1. Constructs a single `RealtimeClient` using `appId` + `apiBaseUrl` from
 *      `BridgeConfigService`.
 *   2. Calls `useBridge().attachToRealtimeClient(realtime)` so the billing
 *      stores (subscription, quotas, entitlements) react to live pushes.
 *   3. Wires `setOnOpen` / `setOnClose` to mirror connection state into the
 *      reactive `realtimeStatus` signal.
 *   4. Wires `setOnSnapshot` to call `applySessionSnapshot(...)` and dispatch
 *      the snapshot through `bridgeEvents`.
 *   5. Wires `setOnUserState` so a server-side claims-change forces a token
 *      refresh on `AuthService`.
 *   6. Reacts to `AuthService.tokens`: realtime channel identity scoping
 *      (setAppId/setWorkspaceId/setUserId) + explicit reauthorize on token-only
 *      refresh + quota HTTP options reconfiguration.
 *   7. Registers the canonical billing-family event handlers via
 *      `useBridge().handle({...})` so `subscription.*` / `payment.*` /
 *      `dunning.*` / `quota.updated` / `entitlements.changed` flow into
 *      `bridgeEvents._dispatch()`.
 *   8. Exposes chainable open-subscriber set so capability bootstrappers (flag
 *      attach, etc.) layer their own behavior without clobbering core handlers.
 *
 * `start()` is idempotent — repeated calls are a no-op.
 */
import { PRODUCTION_API_BASE_URL } from '../config/api-address';
import {
  Injectable,
  Injector,
  effect,
  runInInjectionContext,
  type Signal,
} from '@angular/core';
import {
  RealtimeClient,
  type FlagChange,
  type QuotaSnapshot,
  type RealtimeClientConfig,
  type RealtimeStatus,
  type SessionSnapshotMessage,
  type UserStateMessage,
  useBridge,
} from '@nebulr-group/bridge-auth-core';

import { BridgeConfigService } from '../config/bridge-config.service';
import { AuthService } from '../shared/services/auth.service';
import { logger } from '../shared/logger';
import {
  applyCatchUpSnapshot,
  applyEntitlementsChanged,
  applySessionSnapshot,
  applySubscriptionPlanChanged,
  tenantEntitlementsSignal,
  tenantSubscriptionSignal,
  type SessionSnapshotData,
} from './snapshot-stores';
import { bridgeEvents } from './events';
import { _setRealtimeStatus, _setRealtimeStatusDetail } from './realtime-status';
import { setPlansLoader } from './dev-attributes';
import { notifyAllFlagsChanged } from '../flags/registry';
import { tokenStaleHandlerOf } from './token-stale';
import { billingEventReceived } from '../billing/billing-refresh';
import {
  clearPendingAuthorizationChange,
  pendingAuthorizationChange,
  trackAuthorizationChange,
} from './pending-authorization-change';

const DEFAULT_API_BASE_URL = PRODUCTION_API_BASE_URL;

/** `GET /usage/quota/:metric`; `policy` is optional because an older bridge-api omits it. */
type QuotaCatchUpBody =
  | (Omit<QuotaSnapshot, 'percent_used' | 'policy' | 'label'> & { policy?: 'hard' | 'metered' })
  | null;

/**
 * Why a route verdict may have changed without a flag changing (TBP-654): a
 * plan change, an entitlements change, a server-side user state change, or a
 * new access token (sign-in, refresh, sign-out).
 */
export type BridgeAuthorizationChangeReason =
  | 'subscription.plan_changed'
  | 'entitlements.changed'
  | 'user.state_changed'
  | 'token'
  /** TBP-660 — the post-reconnect catch-up found state the live channel missed. */
  | 'reconnect';

export interface StartBridgeRuntimeOptions {
  /**
   * Pass-through realtime overrides. `apiBaseUrl`, `apiKey`, `appId`, and
   * `getAuthToken` are owned by the runtime and ignored here.
   */
  realtime?: Partial<
    Omit<RealtimeClientConfig, 'apiBaseUrl' | 'apiKey' | 'appId' | 'getAuthToken'>
  >;
  /**
   * HTTP used by the on-open catch-up (TBP-660, TBP-686). Defaults to the global
   * `fetch`; tests pass a stub.
   */
  fetch?: typeof fetch;
}

@Injectable({ providedIn: 'root' })
export class BridgeRuntimeService {
  private _realtime: RealtimeClient | undefined;
  private _currentAuthToken: string | undefined;
  private _started = false;
  // TBP-686 — the first catch-up of this runtime reports what it recovers as
  // the push it replaces, not as a reconnect.
  private _caughtUpOnce = false;
  private _prevAuthToken: string | undefined;
  // TBP-700 — bookkeeping for reconcileUserState(): a reconcile refresh is in
  // flight, whether its token changed anything, how many socket swaps
  // reconciles caused in a row, and the coalescing gate for an open storm.
  private _reconciling = 0;
  private _reconcileSawChange = false;
  private _reconcileSwapsInARow = 0;
  private _reconcileInFlight = false;
  private _reconcileQueued = false;
  // TBP-660 / TBP-686 — HTTP for the on-open catch-up, and a sequence number so a
  // slow catch-up that a newer reconnect superseded cannot write old state back.
  private _fetch: typeof fetch = (input, init) => globalThis.fetch(input, init);
  private _catchUpSeq = 0;
  private _apiBaseUrl = DEFAULT_API_BASE_URL;

  private readonly _onOpenSubs = new Set<() => void>();
  private readonly _onCloseSubs = new Set<() => void>();
  private readonly _onSnapshotSubs = new Set<(msg: SessionSnapshotMessage) => void>();
  // TBP-575 — flag mutations received on the wire, fanned out so the bootstrap
  // can re-check the page the user is on when a flag its route rule names moves.
  private readonly _onFlagChangeSubs = new Set<(change: FlagChange) => void>();
  private readonly _onUserStateSubs = new Set<(event: { reason: string }) => void>();
  private readonly _onTokensSubs = new Set<(accessToken: string | undefined) => void>();
  // TBP-644 — full realtime status (state + reason + whose side + retrying).
  private readonly _onStatusSubs = new Set<(status: RealtimeStatus) => void>();
  // TBP-654 — anything that can change a route verdict without a flag changing.
  private readonly _onAuthorizationChangeSubs = new Set<
    (reason: BridgeAuthorizationChangeReason) => void
  >();

  constructor(
    private configService: BridgeConfigService,
    private authService: AuthService,
    private injector: Injector,
  ) {}

  /**
   * Start the Bridge runtime. Idempotent — repeated calls are a no-op. Reads
   * `appId` + `apiBaseUrl` from `BridgeConfigService`. Must be called AFTER
   * `BridgeConfigService.initConfig({...})` runs (the bootstrap service
   * guarantees this ordering).
   */
  start(options: StartBridgeRuntimeOptions = {}): void {
    if (this._started) return;
    this._started = true;

    const config = this.configService.getConfig();
    const apiBaseUrl = config.apiBaseUrl ?? DEFAULT_API_BASE_URL;
    this._apiBaseUrl = apiBaseUrl;
    if (options.fetch) this._fetch = options.fetch;

    // Wire the lazy plan-catalog loader. Fetches the workspace plan catalog
    // from cloud-views; the lazy slice dedups + caches the result.
    setPlansLoader(async () => this.fetchPlans());

    // TBP-644 — seed the token synchronously. The tokens effect below first
    // runs on a later tick; seeding here means start() connects with the
    // session that already exists, and that first effect run is not mistaken
    // for a sign-in (which would reauthorize a connection still being made).
    const initialToken = this.authService.tokens()?.accessToken ?? undefined;
    this._currentAuthToken = initialToken;
    this._prevAuthToken = initialToken;

    this._realtime = new RealtimeClient({
      ...(options.realtime ?? {}),
      apiBaseUrl,
      apiKey: config.appId,
      appId: config.appId,
      getAuthToken: () => this._currentAuthToken,
      // TBP-644 — a refused connection gets ONE session refresh per episode
      // (auth-core enforces the once) and reconnects with the new token
      // instead of parking. A signed-out session has nothing to refresh. Loop
      // safety: the refreshed token lands in the tokens effect, whose
      // reauthorize() is a no-op while that episode is still connecting, and
      // the reconcile after the reconnect (TBP-700) mints once more and stops
      // there — a token that changes nothing does not replace the socket.
      refreshAuthToken:
        options.realtime?.refreshAuthToken ??
        (async () => {
          if (!this._currentAuthToken) return undefined;
          try {
            const tokens = await this.authService.getBridgeAuth().refreshTokens();
            return tokens?.accessToken ?? undefined;
          } catch {
            return undefined;
          }
        }),
    });

    // TBP-700 — when to catch up. Every repair below only works if it reads the
    // server AFTER every channel is live: anything published before that is
    // already in the database and the read sees it, anything after arrives on
    // the socket. `open` fires on the FIRST accepted subscription, with the
    // user channel possibly still pending, so auth-core's `setOnSubscribed`
    // ("every channel answered") is the trigger; a client without it falls
    // back to `open`.
    //
    // One trigger for the first connect, a genuine reconnect and the one our
    // own reauthorize() causes alike: losing pushes is a property of the socket
    // swap, whoever caused it (TBP-660), and the first connect is where the
    // snapshot push always loses its race (TBP-686).
    const realtimeWithSubscribed = this._realtime as RealtimeClient & {
      setOnSubscribed?: (hook: () => void) => void;
    };
    const catchUpOnSubscribed = typeof realtimeWithSubscribed.setOnSubscribed === 'function';
    if (catchUpOnSubscribed) {
      realtimeWithSubscribed.setOnSubscribed!(() => this.requestCatchUp());
    }

    this._realtime.setOnOpen(() => {
      _setRealtimeStatus('open');
      // No token refresh here any more (TBP-700). It used to run on genuine
      // reconnects only, skipping the one our own reauthorize() caused (the
      // TBP-644 loop guard) — and that skipped reconnect is exactly where a
      // role change published during the swap was lost for good. The reconcile
      // in requestCatchUp() now mints once on EVERY connect and cannot loop:
      // see reconcileUserState().
      if (!catchUpOnSubscribed) this.requestCatchUp();
      for (const fn of this._onOpenSubs) {
        try {
          fn();
        } catch {
          /* subscriber errors swallowed */
        }
      }
    });

    this._realtime.setOnClose(() => {
      _setRealtimeStatus('closed');
      for (const fn of this._onCloseSubs) {
        try {
          fn();
        } catch {
          /* subscriber errors swallowed */
        }
      }
    });

    // TBP-575 / TBP-644 — connected, handshaken, and subscribed to nothing.
    // Distinct from 'closed': no reconnect is coming, but nothing will arrive.
    // bridge-svelte wired this; angular never did, so a deaf connection read
    // as 'open' here. Guarded: an older auth-core has no such hook.
    this._realtime.setOnDegraded?.(() => {
      _setRealtimeStatus('degraded');
    });

    // TBP-644 — the full status: why the connection is not working, whose side
    // the fault is on, and whether it is still retrying. Guarded for the same
    // reason as setOnDegraded.
    this._realtime.setOnStatusChange?.((status) => {
      _setRealtimeStatusDetail(status);
      for (const fn of this._onStatusSubs) {
        try {
          fn(status);
        } catch {
          /* subscriber errors swallowed */
        }
      }
    });

    // TBP-575 — a flag changed on the wire. auth-core has already applied it to
    // the FF 2.0 cache (what the route guard evaluates). The legacy
    // FeatureFlagService cache an app can still reach is cleared, and
    // subscribers hear about it: a route flag is a live kill switch only if
    // the page it gates is re-checked while the user is on it. Guarded: an
    // older auth-core has no such hook.
    this._realtime.setOnFlagChange?.((change) => {
      try {
        this.authService.getBridgeAuth().invalidateFeatureFlagCache();
      } catch {
        /* BridgeAuth not initialised yet — nothing cached */
      }
      this.emitFlagChange(change);
    });

    this._realtime.setOnSnapshot((msg) => {
      try {
        applySessionSnapshot(msg.data);
      } catch {
        /* store updates shouldn't throw, defensive */
      }
      bridgeEvents._dispatch(msg);
      for (const fn of this._onSnapshotSubs) {
        try {
          fn(msg);
        } catch {
          /* subscriber errors swallowed */
        }
      }
    });

    // user.state_changed → token refresh. Fresh tokens flow back through the
    // tokens effect below and re-bind channel scopes / re-eval flags.
    this._realtime.setOnUserState(async (msg: UserStateMessage) => {
      // TBP-654 — role / plan / attribute changes can flip a route verdict.
      // This starts the token refresh (or joins the one a preceding
      // plan_changed started).
      this.authorizationChanged('user.state_changed');
      for (const fn of this._onUserStateSubs) {
        try {
          fn({ reason: msg.reason });
        } catch {
          /* subscriber errors swallowed */
        }
      }
      // Never rejects; a failed refresh is picked up by the next scheduled one.
      await pendingAuthorizationChange();
      // The refresh this joined may have been minted BEFORE the server bumped
      // the token version this message announces: a plan_changed that arrived
      // first started it, and the server bumps after publishing plan_changed.
      // Such a token carries the new plan but is `TOKEN_VERSION_STALE` for
      // every version-checked endpoint (`/billing/state` 401 → "Subscription
      // unavailable" on stage). One follow-up refresh, only when the token we
      // ended up with is behind the announced version — so it cannot loop, and
      // an older server that sends no version keeps the single refresh.
      const announced = (msg as { tokenVersion?: unknown }).tokenVersion;
      if (typeof announced === 'number') {
        const tv = decodeJwtPayload(this._currentAuthToken ?? '')?.['tv'];
        if (typeof tv === 'number' && tv < announced) {
          await this.refreshForAuthorizationChange();
        }
      }
    });

    // Bind billing stores to this realtime client so subscription / quotas /
    // entitlements react to live pushes.
    useBridge().attachToRealtimeClient(this._realtime);

    // Billing-family events flow through the unified bridge events surface.
    //
    // TBP-644 — the two pushes that carry the complete new value also move the
    // `bridge.tenant.*` signals, which were otherwise written only by
    // `session.snapshot`. A plan change never re-sends a snapshot, so without
    // this an upgraded app kept rendering the old plan until a reload. The
    // signal is patched BEFORE dispatch so a `bridge.events` handler that reads
    // `bridge.tenant.subscription()` already sees the new plan. Lifecycle events
    // are deliberately not mirrored: their payloads carry no status.
    //
    // TBP-762 — every billing event also goes through the billing refresh
    // rule, which re-reads the plan list, the billing state and the plan's
    // features for the events that change them (`BILLING_REFRESH_EVENTS`).
    const billing = (msg: { kind: string }) => {
      billingEventReceived(msg.kind, this.authService);
      bridgeEvents._dispatch(msg as Parameters<typeof bridgeEvents._dispatch>[0]);
    };
    useBridge().handle({
      'subscription.plan_changed': (msg) => {
        try { applySubscriptionPlanChanged(msg); } catch { /* signal updates shouldn't throw, defensive */ }
        this.authorizationChanged('subscription.plan_changed');
        billing(msg);
      },
      'payment.failed': billing,
      'payment.succeeded': billing,
      'subscription.created': billing,
      'subscription.updated': billing,
      'subscription.canceled': billing,
      'subscription.reactivated': billing,
      'subscription.trial_started': billing,
      'subscription.trial_ending_soon': billing,
      'subscription.trial_converted': billing,
      'subscription.trial_expired': billing,
      'dunning.entered': billing,
      'dunning.retry_scheduled': billing,
      'dunning.recovered': billing,
      'dunning.exhausted': billing,
      'quota.updated': (msg) => bridgeEvents._dispatch(msg),
      'entitlements.changed': (msg) => {
        // Only the payload-carrying variant has a map; the signal-only one is a no-op here.
        try { applyEntitlementsChanged(msg as { entitlements?: unknown }); } catch { /* defensive */ }
        this.authorizationChanged('entitlements.changed');
        bridgeEvents._dispatch(msg);
      },
    });

    // Token-driven channel scoping. Svelte uses a tokenStore subscription; here
    // an Angular effect over AuthService.tokens. The effect must run in an
    // injection context.
    const tokensSignal: Signal<ReturnType<AuthService['getToken']>> = this.authService.tokens;
    runInInjectionContext(this.injector, () => {
      effect(() => {
        const tokens = tokensSignal();
        this.onTokensChanged(tokens?.accessToken, apiBaseUrl);
      });
    });

    // Best-effort start. RealtimeClient gracefully no-ops if the workspace's
    // `/realtime/config` returns `kind: 'noop'`.
    void this._realtime.start();
  }

  /**
   * TBP-644 — the realtime connection must be re-authorized whenever the token
   * VALUE changes: rotation (A → B), but also first sign-in (none → A) and
   * sign-out (A → none). Keying this on rotation only meant a session that
   * signed in after bootstrap kept the anonymous connection — or stayed parked
   * after a refusal — until something else reconnected it.
   */
  private reauthorizeForTokenChange(): void {
    if (!this._realtime) return;
    void this._realtime.reauthorize();
  }

  private onTokensChanged(accessToken: string | undefined, apiBaseUrl: string): void {
    const prevAuthToken = this._prevAuthToken;
    this._currentAuthToken = accessToken;
    this._prevAuthToken = accessToken;
    let tokenChanged = prevAuthToken !== accessToken;
    let reauthorize = tokenChanged;

    // TBP-700 — the token minted by the post-(re)connect reconcile.
    if (tokenChanged && this._reconciling > 0) {
      if (this._realtime?.getState() === 'open' && sameAuthorization(prevAuthToken, accessToken)) {
        // Only its timing moved: nothing was missed, every verdict taken with
        // the old token stands, and the socket that was just subscribed has
        // exactly this authority. Replacing it would open the very window
        // this repair exists for — and loop.
        tokenChanged = false;
        reauthorize = false;
      } else {
        // The server moved on while we were not listening: the lost
        // `user.state_changed`, recovered. Re-authorize like the push would
        // have — bounded, so a claim that differs on every mint cannot turn
        // this into a reconnect loop.
        this._reconcileSawChange = true;
        if (this._reconcileSwapsInARow >= MAX_RECONCILE_SWAPS) reauthorize = false;
        else this._reconcileSwapsInARow += 1;
      }
    }

    const config = this.configService.getConfig();
    // Quota store hydrate requests carry the current access token.
    try {
      useBridge().quotas.configure({
        apiBaseUrl,
        appId: config.appId,
        accessToken: accessToken ?? null,
        // TBP-762 — a quota read right after a checkout renews the sign-in and
        // retries instead of failing on `401 TOKEN_VERSION_STALE`.
        onTokenStale: this.tokenStaleHandler(),
      });
    } catch {
      /* quota hydration falls back to live pushes only */
    }

    if (this._realtime) {
      if (!accessToken) {
        // Logout — drop user + workspace channel scopes. The app channel keeps
        // its anonymous app-id auth.
        this._realtime.setUserId(undefined);
        this._realtime.setWorkspaceId(undefined);
      } else {
        const claims = decodeJwtPayload(accessToken);
        if (claims) {
          this._realtime.setAppId(
            typeof claims['aid'] === 'string' ? (claims['aid'] as string) : undefined,
          );
          this._realtime.setWorkspaceId(
            typeof claims['tid'] === 'string' ? (claims['tid'] as string) : undefined,
          );
          this._realtime.setUserId(
            typeof claims['sub'] === 'string' ? (claims['sub'] as string) : undefined,
          );
        }
      }
      // setUserId is a no-op when the user is unchanged (token-only refresh),
      // and a setter-driven reconnect waits out a backoff and cannot lift a
      // parked refusal — so reauthorize explicitly on every value change,
      // including sign-out (reconnect as the signed-out session now, rather
      // than riding the old user's socket until something else drops it).
      if (reauthorize) this.reauthorizeForTokenChange();
    }

    // Notify capability bootstrappers (e.g. flag eval context) of the change —
    // on sign-out too. TBP-653: this used to return early for a missing token,
    // so the flag eval context kept the signed-out user's claims (plan, role,
    // tenant) and route rules kept evaluating as that user.
    for (const fn of this._onTokensSubs) {
      try {
        fn(accessToken);
      } catch {
        /* subscriber errors swallowed */
      }
    }

    // TBP-654 — every verdict taken with the old token is suspect. Fired after
    // the subscribers above so the flag eval context already holds the new
    // claims when the current route is re-checked.
    if (tokenChanged) this.authorizationChanged('token');
  }

  /**
   * TBP-660 / TBP-686 / TBP-700 — what every (re)connect runs once its channels
   * are live: the state catch-up below, and the user-state reconcile. Signed-out
   * sessions have no workspace or user state to repair. Never throws.
   */
  private requestCatchUp(): void {
    if (!this._currentAuthToken) return;
    const firstConnect = !this._caughtUpOnce;
    this._caughtUpOnce = true;
    this.catchUpAfterOpen(firstConnect).catch(() => {
      /* both halves are best-effort already; this keeps anything that slips
         through from surfacing as an unhandled rejection in the app */
    });
    this.reconcileUserState();
  }

  /**
   * TBP-700 — the same repair for the user's own state: role, privileges,
   * anything that bumps the server's tokenVersion and publishes
   * `user.state_changed`. That push is lost exactly like the others when it is
   * published while the socket is being replaced, and nothing recovered it:
   * the session snapshot's `user` is read from the token being presented, and
   * the reconnect our own reauthorize() caused skipped the token refresh (the
   * TBP-644 loop guard). On bridge-svelte's stage runs a role change landed in
   * that window 4 of 4 times, and the user kept the old role until a reload.
   *
   * The server's current tokenVersion and claims are only available by
   * minting, so every connect and reconnect ends with ONE refresh, and the
   * token that comes back is compared with the one we had (onTokensChanged):
   *   - same authority (only iat/exp/jti moved): nothing was missed, and the
   *     socket that was just subscribed stays — no swap, so no loop;
   *   - anything else (tv, role, plan…): that IS the missed change. It is
   *     handled like the push would have been — the route guard re-checks and
   *     the socket is re-authorized with the new token — and the reconnect
   *     reconciles again, which then finds nothing new.
   *
   * `fresh: true` keeps this from joining a refresh that started before the
   * channels were live, whose token could predate the very change we are
   * looking for. Opens that land while one is in flight coalesce into ONE
   * follow-up, so an open storm costs one refresh at a time.
   */
  private reconcileUserState(): void {
    if (!this._currentAuthToken || !this._realtime) return;
    if (this._reconcileInFlight) {
      this._reconcileQueued = true;
      return;
    }
    this._reconcileInFlight = true;
    const rt = this._realtime;
    void this.reconcileOnce(rt).finally(() => {
      this._reconcileInFlight = false;
      if (this._reconcileQueued && this._realtime === rt) {
        this._reconcileQueued = false;
        this.reconcileUserState();
      }
    });
  }

  private async reconcileOnce(rt: RealtimeClient): Promise<void> {
    let bridgeAuth: ReturnType<AuthService['getBridgeAuth']>;
    try {
      bridgeAuth = this.authService.getBridgeAuth();
    } catch {
      return; // BridgeAuth not initialised — nothing to refresh with.
    }
    this._reconciling += 1;
    this._reconcileSawChange = false;
    try {
      const tokens = await bridgeAuth.refreshTokens({ fresh: true });
      const next = (tokens as { accessToken?: unknown } | null | undefined)?.accessToken;
      // Judged here, while the reconcile is still marked in flight: Angular
      // runs the tokens effect later, when this bookkeeping has already been
      // cleared. The effect then sees an unchanged value.
      if (typeof next === 'string' && next !== this._currentAuthToken && this._realtime === rt) {
        this.onTokensChanged(next, this._apiBaseUrl);
      }
    } catch {
      // Best-effort: auth-core's TOKEN_VERSION_STALE retry and the next
      // reconnect are the fallbacks.
    } finally {
      this._reconciling -= 1;
      if (!this._reconcileSawChange) this._reconcileSwapsInARow = 0;
    }
  }

  /**
   * TBP-660 / TBP-686 — one catch-up per open (the first connect included):
   * `GET /session/init`, `GET /billing/state` and `GET /entitlements`, applied
   * to auth-core's billing stores and to the `bridge.tenant.*` / `bridge.app.*`
   * / `bridge.user` signals, plus a re-read of every quota metric the app has
   * already hydrated. Reports an authorization change only when the plan or the
   * entitlements actually moved, so a routine open costs a few GETs and nothing
   * else. Signed-out sessions have no workspace state to repair. Never throws.
   *
   * Storm safety: every open supersedes the catch-up before it (`_catchUpSeq`),
   * so an open storm ends with the answer fetched after the newest socket went
   * live. The requests go through `this._fetch`, never through a
   * token-refreshing path, so they cannot feed the token → reauthorize → open
   * loop described in setOnOpen.
   */
  private async catchUpAfterOpen(firstConnect: boolean): Promise<void> {
    const accessToken = this._currentAuthToken;
    if (!accessToken) return;
    const seq = ++this._catchUpSeq;

    let appId: string;
    let base: string;
    try {
      const config = this.configService.getConfig();
      appId = config.appId;
      base = (config.apiBaseUrl ?? DEFAULT_API_BASE_URL).replace(/\/+$/, '');
    } catch {
      return;
    }
    await Promise.all([
      this.catchUpSessionState(seq, accessToken, base, appId, firstConnect),
      this.catchUpQuotaSnapshots(seq, accessToken, base, appId),
    ]);
  }

  /**
   * A newer catch-up, a different session or a stopped runtime owns the stores
   * now. A new token for the SAME user, workspace and app is not a new session:
   * the reconcile rotates the token on every open, concurrently with these
   * reads (TBP-700).
   */
  private catchUpSuperseded(seq: number, accessToken: string): boolean {
    return seq !== this._catchUpSeq || !sameSession(accessToken, this._currentAuthToken);
  }

  private async catchUpSessionState(
    seq: number,
    accessToken: string,
    base: string,
    appId: string,
    firstConnect: boolean,
  ): Promise<void> {
    const auth = { Authorization: `Bearer ${accessToken}` };
    const [session, billing, entitlementsBody] = await Promise.all([
      this.getJson(`${base}/session/init`, { ...auth, 'x-app-id': appId }),
      this.getJson(`${base}/billing/state`, { ...auth, 'x-app-id': appId }),
      this.getJson(`${base}/entitlements`, auth),
    ]);
    if (this.catchUpSuperseded(seq, accessToken)) return;

    let planChanged = false;
    let entitlementsChanged = false;

    // TBP-686 — the session snapshot the push may have lost: tenant id and
    // name, app branding and user, plus plan and entitlements. Throughout this
    // method a slice that was empty before is hydration, not a change: the
    // delivered push never reports one, and this must not do more than the
    // push it replaces (no route re-check, no token refresh on a first load).
    if (session && typeof session === 'object') {
      try {
        const data = session as SessionSnapshotData;
        const moved = applyCatchUpSnapshot(data);
        planChanged ||= moved.planChanged;
        entitlementsChanged ||= moved.entitlementsChanged;
        const map = data.tenant?.entitlements;
        if (map && typeof map === 'object' && !Array.isArray(map)) {
          // Keep auth-core's copy (what flag targeting reads) in step too —
          // hydration included, so it is written unconditionally.
          try {
            useBridge().entitlementsStore.applyEntitlementsChanged(map);
          } catch {
            /* auth-core store unavailable — the tenant signal already moved */
          }
        }
      } catch {
        /* defensive — a malformed answer must not skip the halves below */
      }
    }

    const state = billing as { plan?: { slug?: unknown; name?: unknown }; status?: unknown } | null;
    if (state && typeof state.plan?.slug === 'string') {
      const before = tenantSubscriptionSignal();
      try {
        useBridge().subscription.hydrate(state as Parameters<ReturnType<typeof useBridge>['subscription']['hydrate']>[0]);
      } catch {
        /* auth-core store unavailable — the tenant signal below still moves */
      }
      applySubscriptionPlanChanged({ to: state.plan, status: state.status });
      const after = tenantSubscriptionSignal();
      if (before != null && (before.plan?.slug !== after?.plan?.slug || before.status !== after?.status)) {
        planChanged = true;
      }
    }

    const map = (entitlementsBody as { entitlements?: unknown } | null)?.entitlements;
    if (map && typeof map === 'object' && !Array.isArray(map)) {
      const empty = tenantEntitlementsSignal() == null;
      const before = JSON.stringify(tenantEntitlementsSignal());
      try {
        useBridge().entitlementsStore.applyEntitlementsChanged(map as Record<string, boolean>);
      } catch {
        /* auth-core store unavailable — the tenant signal below still moves */
      }
      applyEntitlementsChanged({ entitlements: map });
      if (!empty && before !== JSON.stringify(tenantEntitlementsSignal())) entitlementsChanged = true;
    }

    if (!planChanged && !entitlementsChanged) return;
    // A reconnect keeps the TBP-660 reason. A first connect is not a
    // reconnect: name the change the lost push would have reported, as
    // bridge-svelte does for every catch-up (TBP-686).
    if (!firstConnect) this.authorizationChanged('reconnect');
    else if (planChanged) this.authorizationChanged('subscription.plan_changed');
    else this.authorizationChanged('entitlements.changed');
  }

  // `GET /usage/quota/:metric` — the body auth-core's own lazy hydrate reads,
  // and the shape `applyInitialSnapshot` takes.
  private async catchUpQuotaSnapshots(
    seq: number,
    accessToken: string,
    base: string,
    appId: string,
  ): Promise<void> {
    // TBP-686 — the one live payload the session snapshot does not carry:
    // `quota.updated`. auth-core's QuotaStore hydrates a metric once (lazy
    // GET on first read) and then only moves on live pushes — it never
    // re-reads — so a push lost across a socket swap (every token refresh
    // reauthorizes and swaps it) froze `used` for the rest of the session.
    // Only metrics already hydrated are re-read: a page that never asked about
    // a metric has nothing stale, and an app without quotas pays nothing.
    let quotas: ReturnType<typeof useBridge>['quotas'];
    let metrics: string[];
    try {
      quotas = useBridge().quotas;
      metrics = [...quotas.getAll().keys()];
    } catch {
      return; // no quota surface — nothing to repair
    }
    if (metrics.length === 0) return;

    const headers = { Authorization: `Bearer ${accessToken}`, 'x-app-id': appId };
    await Promise.all(
      metrics.map(async (metric) => {
        // The value this repair replaces. A push that lands while the GET is
        // in flight is NEWER than the answer and must win.
        const before = quotas.getAll().get(metric);
        try {
          const body = await this.getJson(`${base}/usage/quota/${encodeURIComponent(metric)}`, headers);
          if (body === undefined) return; // failed — keep what we have
          if (this.catchUpSuperseded(seq, accessToken)) return;
          if (quotas.getAll().get(metric) !== before) return; // a push won the race
          // `null` is a real answer ("no quota configured") and drops the entry.
          quotas.applyInitialSnapshot(metric, (body ?? null) as QuotaCatchUpBody);
        } catch {
          /* best-effort, per metric: one failure must not skip the others */
        }
      }),
    );
  }

  /**
   * The parsed body, or `undefined` when the request failed. A JSON `null`
   * body stays `null`: for a quota metric that is a real answer.
   */
  private async getJson(url: string, headers: Record<string, string>): Promise<unknown> {
    try {
      const res = await this._fetch(url, { method: 'GET', headers });
      if (!res.ok) return undefined;
      return await res.json();
    } catch {
      return undefined;
    }
  }

  /**
   * TBP-654 — something that can change a route verdict changed without a flag
   * changing. Called exactly once per triggering event and always BEFORE the
   * event reaches `bridgeEvents`, so a handler that navigates is evaluated
   * against fresh state.
   *
   * Angular's route guard evaluates FF 2.0 rules locally, per call, against a
   * live context (plan from the JWT and the billing stores), so there is no
   * verdict cache to fall stale in the guard itself. What does go stale:
   *   - the reactive flag signals (`flagSignal` / `<bridge-feature-flag>`) —
   *     they only recompute when told a flag changed, and a plan or
   *     entitlements push changes a rule's inputs, not the flag;
   *   - auth-core's legacy FeatureFlagService cache (5-min TTL), which apps can
   *     still reach through `AuthService.getBridgeAuth()`;
   *   - the page the user is already on — guards only run on navigation.
   *     Subscribers (`BridgeBootstrapService`) re-check it.
   */
  private authorizationChanged(reason: BridgeAuthorizationChangeReason): void {
    try {
      this.authService.getBridgeAuth().invalidateFeatureFlagCache();
    } catch {
      /* BridgeAuth not initialised yet — nothing cached */
    }
    notifyAllFlagsChanged();
    // A new token IS the refreshed state; every other reason needs one.
    if (reason !== 'token') void this.refreshForAuthorizationChange();
    for (const fn of this._onAuthorizationChangeSubs) {
      try {
        fn(reason);
      } catch {
        /* subscriber errors swallowed */
      }
    }
  }

  /**
   * TBP-654 (upgrade race) — the page shows a new plan as soon as
   * `subscription.plan_changed` patches `bridge.tenant.subscription`, but the
   * access token that carries the new plan only arrives with the next
   * refresh. That refresh used to start on `user.state_changed`, which the
   * server publishes AFTER `plan_changed` (TBP-660), so a user who clicked into
   * a plan-gated route the moment the page said "Pro" was judged on the old
   * token and refused (2 of 6 stage runs on bridge-svelte).
   *
   * So every authorization-affecting event starts the refresh immediately and
   * registers it as the pending authorization change the route guard waits
   * for (bounded) before deciding. One refresh per burst: an event that
   * arrives while one is in flight joins it. No loop: the refreshed token only
   * re-runs `authorizationChanged('token')`, which never refreshes, and the
   * reconnect it causes is flagged self-induced. A signed-out session has no
   * token to refresh and no pending change.
   *
   * The new token is pushed through `onTokensChanged` before the pending
   * change settles. The tokens `effect()` would do it too, but Angular runs
   * effects later, and a guard that resumed in between would still evaluate
   * the old claims. The effect then sees an unchanged value.
   */
  private refreshForAuthorizationChange(): Promise<void> | undefined {
    if (!this._currentAuthToken) return undefined;
    const pending = pendingAuthorizationChange();
    if (pending) return pending;
    let refresh: Promise<unknown>;
    try {
      refresh = Promise.resolve(this.authService.getBridgeAuth().refreshTokens()).then((tokens) => {
        const next = (tokens as { accessToken?: unknown } | null | undefined)?.accessToken;
        if (typeof next === 'string' && next !== this._currentAuthToken && this._started) {
          this.onTokensChanged(next, this._apiBaseUrl);
        }
      });
    } catch (err) {
      // BridgeAuth not initialised — nothing to refresh with.
      refresh = Promise.reject(err);
    }
    return trackAuthorizationChange(refresh);
  }

  /** TBP-762 — `BridgeAuth.tokenStaleHandler()`, or undefined before BridgeAuth exists. */
  private tokenStaleHandler(): (() => Promise<string | null>) | undefined {
    try {
      return tokenStaleHandlerOf(this.authService.getBridgeAuth());
    } catch {
      return undefined;
    }
  }

  /**
   * Fetch the workspace plan catalog (lazy plans slice loader). Rides
   * BridgeAuth's `getPlans()` (Billing 2.0) like svelte/react, rather than
   * hand-rolling a cloud-views fetch.
   */
  private async fetchPlans(): Promise<import('@nebulr-group/bridge-auth-core').Plan[]> {
    return this.authService.getBridgeAuth().getPlans();
  }

  /** Get the shared RealtimeClient. `undefined` until `start()` runs. */
  getRealtime(): RealtimeClient | undefined {
    return this._realtime;
  }

  /** Current access token cached for the realtime `getAuthToken` closure. */
  getCurrentAuthToken(): string | undefined {
    return this._currentAuthToken;
  }

  /** Subscribe to realtime `open` events. Returns an unsubscribe fn. */
  onOpen(handler: () => void): () => void {
    this._onOpenSubs.add(handler);
    return () => this._onOpenSubs.delete(handler);
  }

  /** Subscribe to realtime `close` events. Returns an unsubscribe fn. */
  onClose(handler: () => void): () => void {
    this._onCloseSubs.add(handler);
    return () => this._onCloseSubs.delete(handler);
  }

  /** Subscribe to `session.snapshot` messages. Returns an unsubscribe fn. */
  onSnapshot(handler: (msg: SessionSnapshotMessage) => void): () => void {
    this._onSnapshotSubs.add(handler);
    return () => this._onSnapshotSubs.delete(handler);
  }

  /**
   * Subscribe to realtime status changes (TBP-644): state, the machine-readable
   * reason, whose side a fault is on (`app` / `config` / `bridge` / `network`),
   * whether the client is still retrying, a docs link and a support ref. Fires
   * on every change, not with the current value — read the
   * `realtimeStatusDetail` signal (or `BridgeService.realtimeStatusDetail`)
   * for that. Returns an unsubscribe fn.
   */
  onStatus(handler: (status: RealtimeStatus) => void): () => void {
    this._onStatusSubs.add(handler);
    return () => this._onStatusSubs.delete(handler);
  }

  /**
   * Subscribe to changes that can alter a route guard's verdict without a flag
   * changing (TBP-654): plan change, entitlements change, user state change,
   * new access token. Caches are already invalidated when subscribers run.
   * Returns an unsubscribe fn.
   */
  onAuthorizationChange(handler: (reason: BridgeAuthorizationChangeReason) => void): () => void {
    this._onAuthorizationChangeSubs.add(handler);
    return () => this._onAuthorizationChangeSubs.delete(handler);
  }

  /**
   * Subscribe to flag mutations received on the wire (TBP-575), and to flags
   * whose definition changed across a reconnect (reported by the flags layer
   * through {@link emitFlagChange}). The FF 2.0 cache already holds the new
   * definition when subscribers run. Returns an unsubscribe fn.
   */
  onFlagChange(handler: (change: FlagChange) => void): () => void {
    this._onFlagChangeSubs.add(handler);
    return () => this._onFlagChangeSubs.delete(handler);
  }

  /** Fan a flag change out to {@link onFlagChange} subscribers. Never throws. */
  emitFlagChange(change: FlagChange): void {
    for (const fn of this._onFlagChangeSubs) {
      try {
        fn(change);
      } catch {
        /* subscriber errors swallowed */
      }
    }
  }

  /** Subscribe to `user.state_changed` signals. Returns an unsubscribe fn. */
  onUserState(handler: (event: { reason: string }) => void): () => void {
    this._onUserStateSubs.add(handler);
    return () => this._onUserStateSubs.delete(handler);
  }

  /**
   * Subscribe to access-token changes (login / logout / refresh). Used by the
   * flags layer to push fresh JWT claims into the eval context — the Angular
   * equivalent of svelte's per-capability `tokenStore.subscribe`.
   */
  onTokens(handler: (accessToken: string | undefined) => void): () => void {
    this._onTokensSubs.add(handler);
    return () => this._onTokensSubs.delete(handler);
  }

  /** Stop the runtime. Idempotent. Flushes the realtime client. */
  async stop(): Promise<void> {
    if (this._realtime) {
      try {
        await this._realtime.stop();
      } catch {
        /* already stopped */
      }
      this._realtime = undefined;
    }
    this._currentAuthToken = undefined;
    this._started = false;
    this._caughtUpOnce = false;
    this._reconcileQueued = false;
    this._reconcileSwapsInARow = 0;
    // An in-flight catch-up must not land in a later start() of this service.
    this._catchUpSeq += 1;
    clearPendingAuthorizationChange();
  }
}

// ── helpers ─────────────────────────────────────────────────────────────────

/**
 * TBP-700 — how many socket swaps reconciles may cause in a row. A swap is the
 * right response to a recovered change, and the reconcile after it finds
 * nothing new. A claim that differs on every mint would swap forever — the
 * TBP-644 loop again — so it stops here.
 */
const MAX_RECONCILE_SWAPS = 3;

/** Claims that differ on every mint without meaning anything changed. */
const PER_MINT_CLAIMS = new Set(['iat', 'exp', 'nbf', 'jti', 'auth_time']);

/** Same user, workspace and app — the scope a catch-up read belongs to. */
function sameSession(a: string | undefined, b: string | undefined): boolean {
  if (!a || !b) return false;
  if (a === b) return true;
  const ca = decodeJwtPayload(a);
  const cb = decodeJwtPayload(b);
  if (!ca || !cb) return false;
  return ca['sub'] === cb['sub'] && ca['tid'] === cb['tid'] && ca['aid'] === cb['aid'];
}

/**
 * TBP-700 — two tokens carry the same authority: every claim is equal except
 * the per-mint ones. Unreadable tokens are never the same.
 */
function sameAuthorization(a: string | undefined, b: string | undefined): boolean {
  if (!a || !b) return false;
  const ca = decodeJwtPayload(a);
  const cb = decodeJwtPayload(b);
  if (!ca || !cb) return false;
  const keys = new Set([...Object.keys(ca), ...Object.keys(cb)]);
  for (const k of keys) {
    if (PER_MINT_CLAIMS.has(k)) continue;
    if (JSON.stringify(ca[k]) !== JSON.stringify(cb[k])) return false;
  }
  return true;
}

/** Decode a JWT payload without signature verification (client context only). */
function decodeJwtPayload(token: string): Record<string, unknown> | null {
  try {
    const part = token.split('.')[1];
    if (!part) return null;
    const json = atob(part.replace(/-/g, '+').replace(/_/g, '/'));
    return JSON.parse(json) as Record<string, unknown>;
  } catch {
    return null;
  }
}
