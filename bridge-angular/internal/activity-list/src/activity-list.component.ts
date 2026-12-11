import { afterNextRender, ChangeDetectionStrategy, Component, computed, DestroyRef, inject, input, signal } from '@angular/core';
import type { ActivityEvent, ActivityScope, Member, Role } from '@nebulr-group/bridge-auth-core';
import { errorMessage, getBridge, me, resource, useTranslator } from '@nebulr-group/bridge-angular/internal/core';
import { Alert } from '@nebulr-group/bridge-angular/internal/alert';
import { Spinner } from '@nebulr-group/bridge-angular/internal/spinner';
import { activityCsv, activitySearch, activityWhen, dayEnd, dayStart } from './activity';
import { whatOf, whoOf, type WordsEvent, type WordsLookup } from './activity-words';

const PAGE = 50;

/**
 * The workspace's activity (TBP-73): what happened in it and who did it, newest first, from Bridge's audit log. Bridge
 * decides what each person sees: the whole workspace for those whose role reads its audit log (by default Owner and
 * Admin), else only their own activity. The title says which, from Bridge's answer; nothing here reads a role or a
 * privilege. Read only. "Show more" pages back through the log. A person filter (also a click on a name), a date range
 * and Export CSV narrow and take out what is shown (TBP-1098). The element is bridge-svelte's
 * `<div data-bridge-team-activity>`.
 */
@Component({
	selector: 'bridge-activity-list',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [Alert, Spinner],
	host: { 'data-bridge-team-activity': '', '[attr.data-scope]': 'scope() ?? null' },
	template: `
		<div class="bridge-team-users-header">
			<h3 class="bridge-team-users-title">{{ scope() === null ? t()('team.activity.heading') : scope() === 'own' ? t()('team.activity.own') : t()('team.activity.workspace') }}</h3>
			<button type="button" class="bridge-btn bridge-btn-secondary" data-bridge-activity-export [disabled]="exporting() || rows().length === 0" (click)="exportCsv()">
				{{ exporting() ? t()('team.activity.exporting') : t()('team.activity.export') }}
			</button>
		</div>

		<div class="bridge-team-activity-filters">
			<div class="bridge-team-form-group bridge-team-activity-search">
				<label for="bridge-activity-search">{{ t()('team.activity.search') }}</label>
				<input
					id="bridge-activity-search"
					type="search"
					class="bridge-input"
					data-bridge-activity-search
					[attr.placeholder]="t()('team.activity.searchPlaceholder')"
					[value]="search()"
					(input)="search.set($any($event.currentTarget).value); onSearch()"
				/>
			</div>
			<div class="bridge-team-form-group">
				<label for="bridge-activity-person">{{ t()('team.activity.person') }}</label>
				<select id="bridge-activity-person" class="bridge-input" data-bridge-activity-person [value]="person()" (change)="person.set($any($event.currentTarget).value); load(false)">
					<option value="">{{ t()('team.activity.everyone') }}</option>
					@for (member of choices(); track member.user.id) {
						<option [value]="member.user.id" [selected]="member.user.id === person()">{{ nameOf(member) }}</option>
					}
				</select>
			</div>
			<div class="bridge-team-form-group">
				<label for="bridge-activity-from">{{ t()('team.activity.from') }}</label>
				<input id="bridge-activity-from" type="date" class="bridge-input" data-bridge-activity-from [value]="fromDay()" [attr.max]="toDay() || null" (change)="fromDay.set($any($event.currentTarget).value); load(false)" />
			</div>
			<div class="bridge-team-form-group">
				<label for="bridge-activity-to">{{ t()('team.activity.to') }}</label>
				<input id="bridge-activity-to" type="date" class="bridge-input" data-bridge-activity-to [value]="toDay()" [attr.min]="fromDay() || null" (change)="toDay.set($any($event.currentTarget).value); load(false)" />
			</div>
		</div>

		@if (failure()) {
			<div class="bridge-team-alert"><bridge-alert variant="error">{{ errorMessage(failure(), t()) }}</bridge-alert></div>
		}

		@if (loading() && rows().length === 0) {
			<div class="bridge-team-loading">
				<bridge-spinner [size]="32" />
				<span>{{ t()('team.activity.loading') }}</span>
			</div>
		} @else if (!failure() && rows().length === 0) {
			<div class="bridge-team-empty">
				<p>{{ asked() ? t()('team.activity.noMatch') : t()('team.activity.empty') }}</p>
			</div>
		} @else if (rows().length > 0) {
			<div class="bridge-team-table-wrapper">
				<table class="bridge-team-table">
					<thead>
						<tr>
							<th>{{ t()('team.activity.when') }}</th>
							<th>{{ t()('team.activity.who') }}</th>
							<th>{{ t()('team.activity.what') }}</th>
						</tr>
					</thead>
					<tbody>
						@for (event of rows(); track event.id) {
							<tr [attr.data-activity-type]="event.type">
								<td><span class="bridge-team-user-email">{{ activityWhen(event.time) }}</span></td>
								<td>
									@if (event.actor?.kind === 'person' && event.actor!.id && event.actor!.id !== person()) {
										<button type="button" class="bridge-team-user-name bridge-team-activity-person" data-bridge-activity-who [attr.title]="t()('team.activity.onlyPerson')" (click)="onlyPerson(event.actor!.id!)">{{ who(event) }}</button>
									} @else {
										<div class="bridge-team-user-name">{{ who(event) }}</div>
									}
								</td>
								<td>{{ what(event) }}</td>
							</tr>
						}
					</tbody>
				</table>
			</div>
			@if (next() !== null) {
				<button type="button" class="bridge-btn bridge-btn-secondary" data-bridge-team-more [disabled]="more()" (click)="load(true)">
					{{ more() ? t()('team.activity.loadingMore') : t()('team.showMore') }}
				</button>
			}
		}
	`,
})
export class ActivityList {
	readonly onError = input<((error: unknown) => void) | undefined>(undefined);

	protected readonly t = useTranslator(() => undefined);
	protected readonly errorMessage = errorMessage;
	protected readonly activityWhen = activityWhen;

	// Names for the people and roles the log names. Someone who may not list the team sees names from the events alone.
	private readonly people = resource<readonly Member[]>((client) => client.team.members.list({ limit: 500 }).catch(() => []), ['accounts.']);
	private readonly roles = resource<readonly Role[]>((client) => client.team.roles.list().catch(() => []), ['accounts.']);

	protected readonly search = signal('');
	protected readonly person = signal('');
	protected readonly fromDay = signal('');
	protected readonly toDay = signal('');
	protected readonly exporting = signal(false);
	protected readonly rows = signal<ActivityEvent[]>([]);
	protected readonly next = signal<string | null>(null);
	protected readonly scope = signal<ActivityScope | null>(null);
	protected readonly loading = signal(true);
	protected readonly more = signal(false);
	protected readonly failure = signal<unknown>(null);
	protected readonly asked = signal('');
	private run = 0;

	private readonly lookup: WordsLookup = {
		person: (id) => {
			const member = (this.people().value ?? []).find((each) => each.user.id === id);
			if (member) return [member.user.firstName, member.user.lastName].filter((part) => part && part.trim() !== '').join(' ') || member.user.email;
			const self = me().value;
			if (self && self.id === id) return [self.firstName, self.lastName].filter((part) => part && part.trim() !== '').join(' ') || self.email;
			return null;
		},
		role: (key) => (this.roles().value ?? []).find((each) => each.key === key)?.name ?? null,
	};

	/** Who did it, in the screen's language (read through `t` so the words follow the copy). */
	protected who(event: WordsEvent): string {
		this.t();
		return whoOf(event, this.lookup);
	}

	/** What happened, in the screen's language. */
	protected what(event: WordsEvent): string {
		this.t();
		return whatOf(event, this.lookup);
	}

	/** The filters as Bridge takes them: the search, one person, and whole days in the reader's own time. */
	private filters(): { search: string | undefined; person?: string; from?: string; to?: string } {
		const from = dayStart(this.fromDay());
		const to = dayEnd(this.toDay());
		const person = this.person();
		return {
			search: activitySearch(this.search(), this.people().value ?? []),
			...(person === '' ? {} : { person }),
			...(from === undefined ? {} : { from }),
			...(to === undefined ? {} : { to }),
		};
	}

	protected readonly nameOf = (member: Member): string => [member.user.firstName, member.user.lastName].filter((part) => part && part.trim() !== '').join(' ') || member.user.email;
	protected readonly choices = computed(() => [...(this.people().value ?? [])].sort((a, b) => this.nameOf(a).localeCompare(this.nameOf(b))));

	/** A click on a person's name keeps only their activity. */
	protected onlyPerson(id: string): void {
		this.person.set(id);
		void this.load(false);
	}

	protected async load(append: boolean): Promise<void> {
		const mine = ++this.run;
		const asking = this.filters();
		const query = asking.search;
		if (append) this.more.set(true);
		else this.loading.set(true);
		try {
			const page = await getBridge().activity.list({ limit: PAGE, ...asking, cursor: append ? (this.next() ?? undefined) : undefined });
			if (mine !== this.run) return;
			this.rows.set(append ? [...this.rows(), ...page.events] : [...page.events]);
			this.next.set(page.next);
			this.scope.set(page.scope);
			this.asked.set([query, asking.person, asking.from, asking.to].filter(Boolean).join(' '));
			this.failure.set(null);
		} catch (error) {
			if (mine !== this.run) return;
			this.failure.set(error);
			this.onError()?.(error);
		} finally {
			if (mine === this.run) {
				this.loading.set(false);
				this.more.set(false);
			}
		}
	}

	private timer: ReturnType<typeof setTimeout> | undefined;
	protected onSearch(): void {
		clearTimeout(this.timer);
		this.timer = setTimeout(() => void this.load(false), 250);
	}

	/** Everything the filters keep, as a CSV file the browser saves: every page, up to 5,000 rows. */
	protected async exportCsv(): Promise<void> {
		this.exporting.set(true);
		try {
			const asking = this.filters();
			const all: ActivityEvent[] = [];
			let cursor: string | undefined;
			do {
				const page = await getBridge().activity.list({ limit: 100, ...asking, cursor });
				all.push(...page.events);
				cursor = page.next ?? undefined;
			} while (cursor !== undefined && all.length < 5000);
			const csv = activityCsv(all, (event) => whoOf(event, this.lookup), (event) => whatOf(event, this.lookup));
			const link = document.createElement('a');
			link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
			link.download = `activity-${new Date().toISOString().slice(0, 10)}.csv`;
			document.body.appendChild(link);
			link.click();
			link.remove();
			setTimeout(() => URL.revokeObjectURL(link.href), 1000);
		} catch (error) {
			this.failure.set(error);
			this.onError()?.(error);
		} finally {
			this.exporting.set(false);
		}
	}

	constructor() {
		afterNextRender(() => void this.load(false));
		inject(DestroyRef).onDestroy(() => clearTimeout(this.timer));
	}
}
