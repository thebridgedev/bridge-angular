// Components: the same names as bridge-svelte's (selectors `bridge-<name>`). The pieces an app shows on every page live
// here; the pages and their parts are in `@nebulr-group/bridge-angular/auth`, `/profile`, `/billing` and `/team`, so an app
// that does not import them keeps them out of its first bundle (bridge-svelte has them all in its main entry).
export { FeatureFlag } from '@nebulr-group/bridge-angular/internal/feature-flag';
export type { FeatureFlagFallbackContext, FeatureFlagOffInfo } from '@nebulr-group/bridge-angular/internal/feature-flag';
export { SignOutButton } from '@nebulr-group/bridge-angular/internal/sign-out-button';
export { LiveStatusBadge } from '@nebulr-group/bridge-angular/internal/live-status-badge';
export { ProfileName } from '@nebulr-group/bridge-angular/internal/profile-name';
export { BillingNotice, BillingNotice as BridgeBillingNotice } from '@nebulr-group/bridge-angular/internal/billing-notice';
export { Entitled } from '@nebulr-group/bridge-angular/internal/entitled';
export { QuotaBanner, QuotaBanner as BridgeQuotaBanner } from '@nebulr-group/bridge-angular/internal/quota-banner';
export { QuotaGate } from '@nebulr-group/bridge-angular/internal/quota-gate';
export { BridgeBootstrap } from '@nebulr-group/bridge-angular/internal/bootstrap';
export { BridgeAuthRoutes, BridgeBillingRoutes } from '@nebulr-group/bridge-angular/internal/routes';
export { ProfileMenu } from '@nebulr-group/bridge-angular/internal/profile-menu';
