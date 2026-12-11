import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { billingNotice, type BillingNotice as Notice } from '@nebulr-group/bridge-auth-core';
import { billing, billingGate, canManageBilling, formatDate, peekConfig, plans, useTranslator } from '@nebulr-group/bridge-angular/internal/core';

type Chassis = 'bar' | 'rail' | 'card';
type Severity = 'info' | 'warn' | 'critical' | 'locked';

const SEVERITY: Record<Notice['kind'], Severity> = {
	blocked: 'locked',
	'payment-due': 'critical',
	'needs-plan': 'critical',
	'trial-ending': 'warn',
	ending: 'warn',
	waiting: 'info',
};

const BLOCKED: Notice = { kind: 'blocked' };

/**
 * The one billing notice worth showing now, most urgent first: access locked, a payment due, no plan, a trial ending,
 * the subscription ending, or a plan change waiting. Renders nothing when all is well. A person with the
 * `billingManage` flag gets a link to the billing pages; anyone else is told to ask the workspace owner. Not
 * dismissible: it goes when the facts change.
 *
 * A workspace locked for payment shows to every person, from the lock Bridge keeps (`billingGate`), and at once when
 * your API refuses a write with the lock's 402 through `bridgeFetch`. With `mode="hard"` the lock covers the page as a
 * blocking screen; every other notice stays a banner.
 */
@Component({
	selector: 'bridge-billing-notice',
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		@let shown = notice();
		@let words = copy();
		@if (shown && words && lockscreen()) {
			<div
				class="bridge-billing-lockscreen"
				[class]="klass()"
				[attr.style]="styleText()"
				data-bridge-billing-lockscreen
				role="alertdialog"
				aria-modal="true"
				aria-live="assertive"
				aria-labelledby="bridge-lock-title"
			>
				<div class="bbl-panel">
					<strong id="bridge-lock-title" class="bbl-title">{{ words.title }}</strong>
					<span class="bbl-body">{{ words.body }}</span>
					@if (words.cta && canManage()) {
						<a class="bbl-cta" [attr.href]="href()" data-bridge-billing-notice-cta (click)="handleAction($event)">{{ words.cta }}</a>
					}
				</div>
			</div>
		} @else if (shown && words) {
			<div
				class="bridge-billing-notice"
				[class]="klass()"
				[attr.style]="styleText()"
				data-bridge-billing-notice
				[attr.data-kind]="shown.kind"
				[attr.data-severity]="severity()"
				[attr.data-chassis]="chassis()"
				[attr.role]="urgent() ? 'alert' : 'status'"
				[attr.aria-live]="urgent() ? 'assertive' : 'polite'"
			>
				<div class="bbn-content">
					<strong class="bbn-title">{{ words.title }}</strong>
					<span class="bbn-body">{{ words.body }}</span>
				</div>
				@if (words.cta && canManage()) {
					<a class="bbn-cta" [attr.href]="href()" data-bridge-billing-notice-cta (click)="handleAction($event)">{{ words.cta }}</a>
				}
			</div>
		}
	`,
})
export class BillingNotice {
	/** The notice's shape: a full-width bar, a rail with a left edge, or a card. @default 'rail' */
	readonly chassis = input<Chassis>('rail');
	/** `hard` covers the page with a blocking screen while the workspace is locked for payment; other notices stay banners. @default 'soft' */
	readonly mode = input<'soft' | 'hard'>('soft');
	/** Where the action link goes. @default the plan page for no plan, else the subscription page */
	readonly actionHref = input<string | undefined>(undefined);
	/** Replaces the action link's navigation. */
	readonly onActionClick = input<((notice: Notice) => void) | undefined>(undefined);
	/** Classes for the notice (bridge-svelte's `class`). */
	readonly klass = input<string | undefined>(undefined, { alias: 'class' });
	/** Inline style for the notice (bridge-svelte's `style`). */
	readonly styleText = input<string | undefined>(undefined, { alias: 'style' });

	protected readonly t = useTranslator(() => undefined);
	private readonly config = peekConfig();
	private readonly base = this.config?.billingBase ?? '/subscription';
	protected readonly canManage = canManageBilling();

	// The lock is shown from the gate as well as the billing facts: the gate is read by every person, and a refusal shows it at once.
	protected readonly notice = computed<Notice | null>(() => {
		const facts = billing().value;
		return billingGate().locked ? BLOCKED : facts ? billingNotice(facts) : null;
	});
	protected readonly lockscreen = computed(() => this.mode() === 'hard' && this.notice()?.kind === 'blocked');
	protected readonly severity = computed<Severity>(() => {
		const notice = this.notice();
		return notice ? SEVERITY[notice.kind] : 'info';
	});
	protected readonly urgent = computed(() => this.severity() === 'critical' || this.severity() === 'locked');
	protected readonly href = computed(() => this.actionHref() ?? (this.notice()?.kind === 'needs-plan' ? `${this.base}/plan` : this.base || '/'));
	protected readonly copy = computed(() => {
		const notice = this.notice();
		return notice ? this.copyFor(notice, this.canManage()) : null;
	});

	private planName(key: string): string {
		return plans().value?.find((p) => p.key === key)?.name ?? key;
	}

	private daysLeft(days: number): string {
		const t = this.t();
		if (days <= 0) return t('billing.notice.trialEndsToday');
		return days === 1 ? t('billing.notice.oneDayLeft') : t('billing.notice.daysLeft', { days });
	}

	private copyFor(n: Notice, admin: boolean): { title: string; body: string; cta?: string } {
		const t = this.t();
		const current = billing().value?.plan?.name ?? t('billing.notice.yourPlan');
		const owner = t('billing.notice.contactOwner');
		switch (n.kind) {
			case 'blocked':
				return admin
					? { title: t('billing.notice.lockedTitle'), body: t('billing.notice.lockedBody'), cta: t('billing.updateCard') }
					: { title: t('billing.notice.lockedTitle'), body: owner };
			case 'payment-due':
				return admin
					? { title: t('billing.notice.paymentFailedTitle'), body: t('billing.notice.paymentFailedBody', { plan: current }), cta: t('billing.updateCard') }
					: { title: t('billing.notice.workspacePaymentFailedTitle'), body: t('billing.notice.workspacePaymentFailedBody') };
			case 'needs-plan':
				return admin
					? { title: t('billing.notice.noPlanTitle'), body: t('billing.notice.noPlanBody'), cta: t('billing.notice.choosePlan') }
					: { title: t('billing.notice.noPlanTitle'), body: owner };
			case 'trial-ending':
				return admin
					? { title: t('billing.notice.trialEndingTitle'), body: `${this.daysLeft(n.daysLeft)} ${t('billing.notice.addCardToKeep')}`, cta: t('billing.notice.addCard') }
					: { title: t('billing.notice.trialEndingTitle'), body: this.daysLeft(n.daysLeft) };
			case 'ending': {
				const ends = formatDate(n.periodEnd);
				return admin
					? {
							title: t('billing.notice.endingTitle'),
							body: ends ? t('billing.notice.endsOn', { date: ends }) : t('billing.notice.endingSoon'),
							cta: t('billing.manage'),
						}
					: { title: t('billing.notice.endingTitle'), body: ends ? t('billing.notice.workspaceEndsOn', { date: ends }) : t('billing.notice.workspaceEnding') };
			}
			case 'waiting':
				return n.waitsFor === 'payment'
					? { title: t('billing.notice.waitingTitle'), body: t('billing.notice.waitingBody', { plan: this.planName(n.plan) }) }
					: { title: t('billing.notice.scheduledTitle'), body: t('billing.notice.scheduledBody', { plan: this.planName(n.plan) }) };
		}
	}

	protected handleAction(event: MouseEvent): void {
		const onActionClick = this.onActionClick();
		const notice = this.notice();
		if (!onActionClick || !notice) return;
		event.preventDefault();
		onActionClick(notice);
	}
}
