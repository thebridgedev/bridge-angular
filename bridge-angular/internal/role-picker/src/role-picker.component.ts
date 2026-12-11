import { ChangeDetectionStrategy, Component, computed, ElementRef, inject, input, model, signal, viewChild } from '@angular/core';
import type { AssignableRole } from '@nebulr-group/bridge-auth-core';

/** A role as the picker lists it: Bridge's answer (`team.roles.forAssigning`), plus any entry the dialog adds. */
export type RolePickerRole = Pick<AssignableRole, 'key' | 'name' | 'assignable' | 'reason'>;

/**
 * The role picker of the team dialogs. Every role is listed; one the signed-in person may not assign stays in the
 * list, greyed, with Bridge's one-line reason under it ("Admins can't grant: Manage billing", "Only an Owner can make
 * someone Owner"). Bridge decides who may assign what and says why; this only shows it. The role the member has now
 * stays selectable. The element is bridge-svelte's `<div class="bridge-role-picker" data-bridge-role-picker>`.
 */
@Component({
	selector: 'bridge-role-picker',
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: { class: 'bridge-role-picker', 'data-bridge-role-picker': '', '(focusout)': 'onfocusout($event)' },
	template: `
		<button
			#button
			[attr.id]="id()"
			type="button"
			class="bridge-role-picker-button"
			aria-haspopup="listbox"
			[attr.aria-expanded]="open()"
			[attr.aria-controls]="id() + '-list'"
			[attr.aria-labelledby]="labelledby() === undefined ? null : labelledby() + ' ' + id()"
			[disabled]="disabled()"
			(click)="toggle()"
			(keydown)="onkeydown($event)"
		>
			<span>{{ chosen()?.name ?? value() }}</span><span aria-hidden="true">▾</span>
		</button>
		@if (open()) {
			<ul
				[attr.id]="id() + '-list'"
				class="bridge-role-picker-list"
				role="listbox"
				[attr.aria-labelledby]="labelledby() ?? null"
				tabindex="-1"
				[attr.aria-activedescendant]="active() >= 0 ? id() + '-option-' + active() : null"
				(keydown)="onkeydown($event)"
			>
				@for (role of roles(); track role.key; let at = $index) {
					@let can = selectable(role);
					<!-- The list's keys are on the button and the list. -->
					<li
						[attr.id]="id() + '-option-' + at"
						role="option"
						class="bridge-role-picker-option"
						[attr.aria-selected]="role.key === value()"
						[attr.aria-disabled]="can ? null : 'true'"
						[attr.data-role]="role.key"
						[attr.data-active]="at === active() ? '' : null"
						(click)="choose(role)"
						(mousemove)="can && active.set(at)"
					>
						<span class="bridge-role-picker-name">{{ role.name }}</span>
						@if (role.key === value()) {<span class="bridge-role-picker-check" aria-hidden="true">✓</span>}
						@if (!can && role.reason) {
							<span class="bridge-role-picker-reason" data-bridge-role-reason>{{ role.reason }}</span>
						}
					</li>
				}
			</ul>
		}
	`,
})
export class RolePicker {
	readonly id = input.required<string>();
	/** The roles as Bridge answered them (`team.roles.forAssigning`), plus any entry the dialog adds. */
	readonly roles = input.required<readonly RolePickerRole[]>();
	readonly value = model('');
	/** The member's role now: selectable whatever Bridge says, since keeping it changes nothing. */
	readonly current = input<string | null>(null);
	readonly disabled = input(false);
	readonly labelledby = input<string | undefined>(undefined);

	protected readonly open = signal(false);
	protected readonly active = signal(-1);
	private readonly root = inject<ElementRef<HTMLElement>>(ElementRef);
	private readonly button = viewChild<ElementRef<HTMLButtonElement>>('button');

	protected readonly selectable = (role: RolePickerRole): boolean => role.assignable || role.key === this.current();
	protected readonly chosen = computed(() => this.roles().find((role) => role.key === this.value()));

	protected toggle(): void {
		if (this.disabled()) return;
		this.open.update((open) => !open);
		if (this.open()) this.active.set(Math.max(0, this.roles().findIndex((role) => role.key === this.value())));
	}

	protected choose(role: RolePickerRole): void {
		if (!this.selectable(role)) return;
		this.value.set(role.key);
		this.open.set(false);
		this.button()?.nativeElement.focus();
	}

	private move(step: 1 | -1): void {
		const roles = this.roles();
		if (roles.length === 0) return;
		let at = this.active();
		for (let tries = 0; tries < roles.length; tries++) {
			at = (at + step + roles.length) % roles.length;
			if (this.selectable(roles[at] as RolePickerRole)) break;
		}
		this.active.set(at);
	}

	protected onkeydown(event: KeyboardEvent): void {
		if (this.disabled()) return;
		if (!this.open() && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
			event.preventDefault();
			this.toggle();
			return;
		}
		if (!this.open()) return;
		if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
			event.preventDefault();
			this.move(event.key === 'ArrowDown' ? 1 : -1);
		} else if (event.key === 'Enter' || event.key === ' ') {
			event.preventDefault();
			const role = this.roles()[this.active()];
			if (role !== undefined) this.choose(role);
		} else if (event.key === 'Escape') {
			// Close the list only, never the dialog around it.
			event.preventDefault();
			event.stopPropagation();
			this.open.set(false);
		} else if (event.key === 'Tab') {
			this.open.set(false);
		}
	}

	protected onfocusout(event: FocusEvent): void {
		if (!this.root.nativeElement.contains(event.relatedTarget as Node | null)) this.open.set(false);
	}
}
