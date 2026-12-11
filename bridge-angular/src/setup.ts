// Setting up: provideBridge() (Angular's own style for bridge-svelte's bridgeBootstrap) and the client.
export { provideBridge } from '@nebulr-group/bridge-angular/internal/core';
export type { BridgeConfig, BridgeMessages, FlagRequirement, ResolvedConfig, RouteRule } from '@nebulr-group/bridge-angular/internal/core';
export { bridgeClient, bridgeConfig, getBridge, getConfig } from '@nebulr-group/bridge-angular/internal/core';
export { AUTH_PAGES, BILLING_PAGES } from '@nebulr-group/bridge-angular/internal/core';
export type { AuthPage, BillingPage } from '@nebulr-group/bridge-angular/internal/core';
export { decide, findRule, flagsAllow } from '@nebulr-group/bridge-angular/internal/core';
export type { GuardDecision, GuardInput } from '@nebulr-group/bridge-angular/internal/core';

// State: every store is an Angular signal that keeps `subscribe`.
export type { BridgeSignal } from '@nebulr-group/bridge-angular/internal/core';
export { billing, flags, flagsStatus, liveStatus, me, plans, resource, session, signedIn, usage, user, workspace, workspaces } from '@nebulr-group/bridge-angular/internal/core';
export type { Resource, ResourceStore } from '@nebulr-group/bridge-angular/internal/core';
export { entitlements } from '@nebulr-group/bridge-angular/internal/core';
export type { EntitlementsState } from '@nebulr-group/bridge-angular/internal/core';
export { billingGate, billingLocked } from '@nebulr-group/bridge-angular/internal/core';
export { useQuota } from '@nebulr-group/bridge-angular/internal/core';
export type { Quota, QuotaHandle, QuotaLevel, QuotaState } from '@nebulr-group/bridge-angular/internal/core';

// Flags
export { canManageBilling, canManageTeam, flag, flagReason, requireFlag, useFlag } from '@nebulr-group/bridge-angular/internal/core';

// Signing out
export { logout } from '@nebulr-group/bridge-angular/internal/core';
export type { LogoutOptions, LogoutResult } from '@nebulr-group/bridge-auth-core';

// Calling your API
export { bridgeFetch } from '@nebulr-group/bridge-angular/internal/core';
export { closeUpgrade, onBridgeQuotaExceeded, openUpgrade, parseQuotaRefusal, readPaymentRequired, upgradeRequest } from '@nebulr-group/bridge-angular/internal/core';
export type { BridgeQuotaRefusal, UpgradeDialogProps, UpgradeRequest } from '@nebulr-group/bridge-angular/internal/core';

// Confirming it is you
export { cancelRecheck, confirmItIsYou, recheckRequest, withRecheck } from '@nebulr-group/bridge-angular/internal/core';
export type { RecheckRequest } from '@nebulr-group/bridge-angular/internal/core';

// What one sign-in screen hands to the next, for sign-in pages of your own
export { carryEmail, takeCarriedEmail } from '@nebulr-group/bridge-angular/internal/core';

// Hand-off mode
export { handoffSignIn, readHandoff, returnToProgram } from '@nebulr-group/bridge-angular/internal/core';
export type { HandoffState } from '@nebulr-group/bridge-angular/internal/core';

// Copy
export { errorMessage, setUserLocale, translator } from '@nebulr-group/bridge-angular/internal/core';
export { PROFILE_LANGUAGES, providerName } from '@nebulr-group/bridge-angular/internal/core';
export type { MenuHref } from '@nebulr-group/bridge-angular/internal/core';
export type { BridgeMessageKey, BridgeTranslator } from '@nebulr-group/bridge-angular/internal/core';
export type { PluginMessageKey } from '@nebulr-group/bridge-angular/internal/core';

// The few auth-core names app code needs to use this package
export { BridgeError, codeRefusal, emailConfirmationOf, isBridgeError, isPasswordExpired, managedByProvider, needsRecheck, STANDARD_FLAGS, USER_LANGUAGES } from '@nebulr-group/bridge-auth-core';
export { encodeQr, qrPath } from '@nebulr-group/bridge-angular/internal/core';
export type { QrCode as QrMatrix, QrLevel } from '@nebulr-group/bridge-angular/internal/core';
export type { BillingGateState, Bridge, BridgeErrorKind, EmailCodeStep, Me, MyLogin, PendingEmailChange, ProfileField, QuotaSnapshot, RecheckMethod, SecondStepMethod, SecurityStatus, SessionState, SessionUser, SessionWorkspace, UserLanguage } from '@nebulr-group/bridge-auth-core';

// The billing sections' data, under auth-core's names
export { addons } from '@nebulr-group/bridge-angular/internal/core';
export type { Addon, WorkspaceAddon } from '@nebulr-group/bridge-angular/internal/core';
export type { Invoice, InvoiceLine, InvoiceStatus, PaysBy } from '@nebulr-group/bridge-angular/internal/core';
