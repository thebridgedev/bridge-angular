import { NgTemplateOutlet } from '@angular/common';
import { afterNextRender, ChangeDetectionStrategy, Component, computed, DestroyRef, Directive, effect, ElementRef, inject, Injector, input, model, signal, viewChild, type TemplateRef } from '@angular/core';
import {
	bridgeClient,
	displayName,
	flags,
	initials,
	me,
	menuRows,
	moveFocus,
	openingFocus,
	peekConfig,
	session,
	signedOutLinks,
	useTranslator,
	user,
	workspace,
	workspaces as myWorkspaces,
	type BridgeMessages,
	type MenuHref,
	type MenuRowKey,
} from '@nebulr-group/bridge-angular/internal/core';
import { SignOutButton } from '@nebulr-group/bridge-angular/internal/sign-out-button';
import { WorkspaceChooser } from '@nebulr-group/bridge-angular/internal/workspace-chooser';

let counter = 0;

/**
 * Makes `<bridge-sign-out-button>`'s button a row of the menu: bridge-svelte passes `role="menuitem"`, `tabindex={-1}`
 * and `data-bridge-profile-menu-item` on to the button, which `<bridge-sign-out-button>` does not take as inputs.
 */
@Directive({ selector: 'bridge-sign-out-button[bridgeMenuItem]' })
export class SignOutMenuItem {
	constructor() {
		const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
		const mark = () => {
			const button = host.querySelector('button');
			if (button === null) return;
			button.setAttribute('role', 'menuitem');
			button.setAttribute('tabindex', '-1');
			button.setAttribute('data-bridge-profile-menu-item', '');
		};
		// The button is there once the sign-out button has rendered (its own view is made before this runs).
		queueMicrotask(mark);
		afterNextRender(mark);
	}
}

/**
 * The menu at the top right of an app (TBP-1242).
 *
 * Signed out: Sign in and Sign up. Signed in: the person's initials and name; a click opens their name and email, the
 * workspace switch (only with two or more workspaces, the list opening in the menu), Profile, Security, Team,
 * Subscription, your own rows (`items`) and Sign out. Team shows only to people who may manage the team (the
 * `bridge-team-manage` flag, `teamFlag` to name another), Subscription only to people who may manage billing
 * (`bridge-billing-manage`, `subscriptionFlag`). Every gate is a flag; the menu never reads a role or the plan.
 *
 * Each row opens the package's own page (`/auth/profile`, `/auth/security`, `/auth/team`; `/subscription`) unless you give
 * its address: `profileHref`, `securityHref`, `teamHref`, `subscriptionHref`, `signInHref`, `signUpHref`. `null` or
 * `false` leaves that row out.
 *
 * Sign out is `<bridge-sign-out-button>`: `redirectTo`, `silent` and `onSignOut` are passed to it.
 *
 * On a phone-sized screen (below 480px) the trigger is the initials only and the menu a sheet from the bottom;
 * `[sheet]="true"` or `[sheet]="false"` decides it yourself. Keyboard: Enter, Space or the arrows open it, the arrows, Home
 * and End move, Escape closes and puts focus back on the trigger, Tab leaves.
 *
 * Your own rows: give them `role="menuitem"` and `data-bridge-profile-menu-item`, so they look and move like the others:
 *
 *   <ng-template #items>
 *     <a href="/settings/notifications" role="menuitem" data-bridge-profile-menu-item>Notifications</a>
 *   </ng-template>
 *   <bridge-profile-menu [items]="items" />
 *
 * The element is bridge-svelte's `<div data-bridge-profile-menu>`, inside this one.
 */
@Component({
	selector: 'bridge-profile-menu',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [NgTemplateOutlet, SignOutButton, SignOutMenuItem, WorkspaceChooser],
	template: `
		@if (session().status === 'signed-in') {
			<div
				#root
				[attr.class]="klass() ?? null"
				[attr.style]="styleText() ?? null"
				data-bridge-profile-menu
				[attr.data-open]="open()"
				[attr.data-compact]="narrow()"
				[attr.data-sheet]="asSheet() && open()"
			>
				<button
					#trigger
					type="button"
					data-bridge-profile-menu-trigger
					aria-haspopup="menu"
					[attr.aria-expanded]="open()"
					[attr.aria-controls]="id"
					[attr.aria-label]="t()('profileMenu.open', { name: name() })"
					(click)="onTriggerClick($event)"
					(keydown)="onTriggerKeydown($event)"
				>
					<span data-bridge-profile-avatar aria-hidden="true">{{ letters() }}</span>
					<span data-bridge-profile-name>{{ name() }}</span>
					<svg data-bridge-profile-menu-chevron viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M4 6l4 4 4-4" /></svg>
				</button>

				@if (open()) {
					@if (asSheet()) {
						<div data-bridge-profile-menu-backdrop aria-hidden="true" (click)="close(true)"></div>
					}
					<div
						#list
						[attr.id]="id"
						role="menu"
						tabindex="-1"
						[attr.aria-label]="name()"
						data-bridge-profile-menu-list
						(keydown)="onListKeydown($event)"
						(click)="onListClick($event)"
						(focusin)="onFocusIn($event)"
					>
						<div data-bridge-profile-menu-grip aria-hidden="true"></div>
						@if (header()) {
							<ng-container [ngTemplateOutlet]="header()!" />
						} @else {
							<div data-bridge-profile-menu-header>
								<span data-bridge-profile-avatar aria-hidden="true">{{ letters() }}</span>
								<span data-bridge-profile-menu-who><strong>{{ name() }}</strong>@if (email() && email() !== name()) {<span>{{ email() }}</span>}</span>
							</div>
						}
						<hr data-bridge-profile-menu-separator />

						@if (showWorkspaces()) {
							@if (switching()) {
								<div data-bridge-profile-menu-label>{{ t()('profileMenu.switchWorkspace') }}</div>
								<bridge-workspace-chooser [messages]="messages()" [onSwitch]="closeAndReturn" />
							} @else {
								<button type="button" role="menuitem" tabindex="-1" data-bridge-profile-menu-item data-bridge-profile-menu-workspace aria-haspopup="true" (click)="openSwitch()">
									<span data-bridge-workspace-avatar aria-hidden="true">{{ (currentName() || '?').trim().charAt(0).toUpperCase() }}</span>
									<span>{{ currentName() }}</span>
									<span data-bridge-profile-menu-hint>{{ t()('profileMenu.switch') }} ›</span>
								</button>
							}
							<hr data-bridge-profile-menu-separator />
						}

						@for (row of rows(); track row.key) {
							<a role="menuitem" tabindex="-1" [attr.href]="row.href" data-bridge-profile-menu-item [attr.data-bridge-profile-menu-row]="row.key">{{ rowLabel(row.key) }}</a>
						}
						@if (items()) {<ng-container [ngTemplateOutlet]="items()!" />}

						<hr data-bridge-profile-menu-separator />
						<bridge-sign-out-button bridgeMenuItem [redirectTo]="redirectTo()" [silent]="silent()" [onSignOut]="onSignOut()" [messages]="messages()" />
					</div>
				}
			</div>
		} @else if (session().status === 'signed-out' && (links().signIn !== null || links().signUp !== null)) {
			<div [attr.class]="klass() ?? null" [attr.style]="styleText() ?? null" data-bridge-profile-menu data-signed-out="true">
				@if (links().signIn !== null) {<a [attr.href]="links().signIn" data-bridge-profile-menu-sign-in>{{ t()('profileMenu.signIn') }}</a>}
				@if (links().signUp !== null) {<a [attr.href]="links().signUp" class="bridge-btn-primary" data-bridge-profile-menu-sign-up>{{ t()('profileMenu.signUp') }}</a>}
			</div>
		}
	`,
})
export class ProfileMenu {
	/** Signed out: the sign-in link. @default the package's sign-in page; `null` or `false` leaves it out */
	readonly signInHref = input<MenuHref>(undefined);
	/** Signed out: the sign-up button. @default the package's sign-up page; `null` or `false` leaves it out */
	readonly signUpHref = input<MenuHref>(undefined);
	/** @default the package's profile page (`/auth/profile`); `null` or `false` leaves the row out */
	readonly profileHref = input<MenuHref>(undefined);
	/** @default the package's security page (`/auth/security`); `null` or `false` leaves the row out */
	readonly securityHref = input<MenuHref>(undefined);
	/** @default the package's team page (`/auth/team`); `null` or `false` leaves the row out */
	readonly teamHref = input<MenuHref>(undefined);
	/** @default the package's subscription page (`/subscription`); `null` or `false` leaves the row out */
	readonly subscriptionHref = input<MenuHref>(undefined);
	/** The flag that shows Team. @default the app's team flag (`bridge-team-manage`) */
	readonly teamFlag = input<string | undefined>(undefined);
	/** The flag that shows Subscription. @default the app's billing flag (`bridge-billing-manage`) */
	readonly subscriptionFlag = input<string | undefined>(undefined);
	/** The workspace switch, shown only with two or more workspaces. `false` leaves it out. */
	readonly workspaces = input(true);
	/** Passed to `<bridge-sign-out-button>`. */
	readonly redirectTo = input<string | undefined>(undefined);
	/** Passed to `<bridge-sign-out-button>`. */
	readonly silent = input(false);
	/** Passed to `<bridge-sign-out-button>`. */
	readonly onSignOut = input<(() => void) | undefined>(undefined);
	/** `'auto'`: a sheet from the bottom below 480px. */
	readonly sheet = input<'auto' | boolean>('auto');
	/** Whether the menu is open; `[(open)]` to open or close it from your code. */
	readonly open = model(false);
	/** Your own rows, between the built-in rows and Sign out. */
	readonly items = input<TemplateRef<unknown> | null | undefined>();
	/** Replaces the name and email at the top of the menu. */
	readonly header = input<TemplateRef<unknown> | null | undefined>();
	readonly messages = input<BridgeMessages | undefined>(undefined);
	/** Classes for the menu (bridge-svelte's `class`). */
	readonly klass = input<string | undefined>(undefined, { alias: 'class' });
	/** Inline style for the menu (bridge-svelte's `style`). */
	readonly styleText = input<string | undefined>(undefined, { alias: 'style' });

	protected readonly id = `bridge-profile-menu-${++counter}`;
	protected readonly t = useTranslator(() => this.messages());
	private readonly config = peekConfig();
	private readonly authBase = this.config?.authBase ?? '/auth';
	private readonly billingBase = this.config?.billingBase ?? '/subscription';
	private readonly injector = inject(Injector);

	protected readonly session = session;
	protected readonly person = computed(() => me().value ?? user() ?? null);
	protected readonly name = computed(() => displayName(this.person()));
	protected readonly letters = computed(() => initials(this.person()));
	protected readonly email = computed(() => me().value?.email ?? user()?.email ?? '');

	// Read with the flags signal, so a flag that changes (Live updates) shows or hides its row at once.
	private flagOn(key: string): boolean {
		void flags();
		const client = bridgeClient();
		return client !== null && client.flags.enabled(key);
	}
	private readonly mayManageTeam = computed(() => this.flagOn(this.teamFlag() ?? this.config?.flagKeys.teamManage ?? 'bridge-team-manage'));
	private readonly mayManageBilling = computed(() => this.flagOn(this.subscriptionFlag() ?? this.config?.flagKeys.billingManage ?? 'bridge-billing-manage'));
	protected readonly rows = computed(() =>
		menuRows({
			authBase: this.authBase,
			billingBase: this.billingBase,
			profileHref: this.profileHref(),
			securityHref: this.securityHref(),
			teamHref: this.teamHref(),
			subscriptionHref: this.subscriptionHref(),
			mayManageTeam: this.mayManageTeam(),
			mayManageBilling: this.mayManageBilling(),
		}),
	);
	protected rowLabel(key: MenuRowKey): string {
		return this.t()(`profileMenu.${key}`);
	}
	protected readonly links = computed(() => signedOutLinks(this.authBase, this.signInHref(), this.signUpHref()));

	private readonly myList = computed(() => myWorkspaces().value ?? []);
	protected readonly showWorkspaces = computed(() => this.workspaces() !== false && this.myList().length >= 2);
	protected readonly currentName = computed(() => workspace()?.name ?? '');
	protected readonly switching = signal(false);

	protected readonly narrow = signal(false);
	protected readonly asSheet = computed(() => this.sheet() === true || (this.sheet() === 'auto' && this.narrow()));

	private readonly root = viewChild<ElementRef<HTMLDivElement>>('root');
	private readonly trigger = viewChild<ElementRef<HTMLButtonElement>>('trigger');
	private readonly list = viewChild<ElementRef<HTMLDivElement>>('list');

	constructor() {
		const destroyRef = inject(DestroyRef);
		afterNextRender(() => {
			// A page without media queries (a test's DOM) keeps the menu as it is.
			if (typeof window.matchMedia !== 'function') return;
			const query = window.matchMedia('(max-width: 480px)');
			this.narrow.set(query.matches);
			const changed = () => this.narrow.set(query.matches);
			query.addEventListener('change', changed);
			destroyRef.onDestroy(() => query.removeEventListener('change', changed));
		});

		// A click outside closes it.
		effect((onCleanup) => {
			if (!this.open()) return;
			const outside = (event: PointerEvent) => {
				const root = this.root()?.nativeElement;
				if (root && !root.contains(event.target as Node)) this.close(false);
			};
			document.addEventListener('pointerdown', outside, true);
			onCleanup(() => document.removeEventListener('pointerdown', outside, true));
		});
	}

	private focusable(): HTMLElement[] {
		const list = this.list()?.nativeElement;
		return list ? Array.from(list.querySelectorAll<HTMLElement>('[role="menuitem"], [data-bridge-workspace-item]:not(:disabled)')) : [];
	}

	/** After the next render (bridge-svelte's `await tick()`). */
	private rendered(): Promise<void> {
		return new Promise((resolve) => afterNextRender(() => resolve(), { injector: this.injector }));
	}

	private async show(focus: 'first' | 'last' | null): Promise<void> {
		this.open.set(true);
		await this.rendered();
		const all = this.focusable();
		if (focus === 'first') all[0]?.focus();
		else if (focus === 'last') all[all.length - 1]?.focus();
		else this.list()?.nativeElement.focus();
	}

	protected close(returnFocus: boolean): void {
		this.open.set(false);
		this.switching.set(false);
		if (returnFocus) this.trigger()?.nativeElement.focus();
	}

	/** The workspace list's `onSwitch`: the menu closes, focus back on the trigger. */
	protected readonly closeAndReturn = (): void => this.close(true);

	protected onTriggerClick(event: MouseEvent): void {
		if (this.open()) return this.close(false);
		// A click from Enter or Space (detail 0) puts focus on the first row, as a menu button does.
		void this.show(event.detail === 0 ? 'first' : null);
	}

	protected onTriggerKeydown(event: KeyboardEvent): void {
		if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
		event.preventDefault();
		void this.show(openingFocus(event.key));
	}

	protected onListKeydown(event: KeyboardEvent): void {
		if (event.key === 'Escape') {
			event.preventDefault();
			return this.close(true);
		}
		if (event.key === 'Tab') return this.close(false);
		const all = this.focusable();
		const next = moveFocus(event.key, all.indexOf(document.activeElement as HTMLElement), all.length);
		if (next === null) return;
		event.preventDefault();
		all[next]?.focus();
	}

	protected onListClick(event: MouseEvent): void {
		const link = (event.target as HTMLElement).closest('a[role="menuitem"]');
		if (link) this.close(false);
	}

	protected onFocusIn(event: FocusEvent): void {
		for (const item of this.focusable()) item.dataset['highlighted'] = String(item === event.target);
	}

	protected async openSwitch(): Promise<void> {
		this.switching.set(true);
		await this.rendered();
		this.focusable()
			.find((item) => item.matches('[data-bridge-workspace-item]'))
			?.focus();
	}
}
