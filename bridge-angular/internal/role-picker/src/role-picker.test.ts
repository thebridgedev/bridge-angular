import { describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { render } from '../../../test/render';
import { componentSource } from '../../../test/source';
import { assignRefusal } from '../../core/src/refusal';
import { RolePicker } from './role-picker.component';

/**
 * The team dialogs' role picker (TBP-1252): every role, those the person may not assign greyed with Bridge's reason, and
 * a refused assignment shown as Bridge words it. The screens never work out who may assign what: they show Bridge's answer.
 */

const picker = componentSource('role-picker');
const edit = componentSource('edit-member-dialog');
const invite = componentSource('invite-dialog');

const roles = [
	{ key: 'ADMIN', name: 'Admin', assignable: true, reason: null },
	{ key: 'BILLING', name: 'Billing', assignable: false, reason: "Admins can't grant: Manage billing" },
	{ key: 'OWNER', name: 'Owner', assignable: false, reason: 'Only an Owner can make someone Owner' },
];

describe('the role picker', () => {
	it("asks Bridge which roles the person may assign, for the member being edited, and shows every one", () => {
		expect(edit).toMatch(/team\.roles\.forAssigning\(member \? \{ memberId: member\.id \} : \{\}\)/);
		expect(invite).toMatch(/team\.roles\.forAssigning\(\)/);
		for (const dialog of [edit, invite]) {
			expect(dialog).toMatch(/<bridge-role-picker /);
			expect(dialog).not.toMatch(/assignable: true \}\)/);
			// No screen reads a role's privileges to decide.
			expect(dialog).not.toMatch(/\.privileges/);
		}
	});

	it("greys a role the person may not assign and says Bridge's reason under it; the member's own role stays selectable", () => {
		expect(picker).toMatch(/\[attr\.aria-disabled\]="can \? null : 'true'"/);
		expect(picker).toMatch(/@if \(!can && role\.reason\)/);
		expect(picker).toMatch(/selectable = \(role: RolePickerRole\): boolean => role\.assignable \|\| role\.key === this\.current\(\);/);
		expect(picker).toMatch(/role="listbox"/);
		expect(picker).toMatch(/role="option"/);
	});

	it('shows every role when opened, greys those Bridge refuses with its reason, and keeps the current role selectable (rendered)', async () => {
		TestBed.resetTestingModule();
		const view = await render(RolePicker, { props: { id: 'p', roles, value: 'BILLING', current: 'BILLING' } });
		(view.element.querySelector('button') as HTMLButtonElement).click();
		await view.html();
		const options = [...view.element.querySelectorAll('li[role="option"]')];
		expect(options.map((li) => li.getAttribute('data-role'))).toEqual(['ADMIN', 'BILLING', 'OWNER']);
		const [admin, billing, owner] = options as [Element, Element, Element];
		expect(admin.getAttribute('aria-disabled')).toBeNull();
		// The member's own role: selectable, no reason, though Bridge says it may not be given.
		expect(billing.getAttribute('aria-disabled')).toBeNull();
		expect(billing.querySelector('[data-bridge-role-reason]')).toBeNull();
		expect(billing.getAttribute('aria-selected')).toBe('true');
		expect(owner.getAttribute('aria-disabled')).toBe('true');
		expect(owner.querySelector('[data-bridge-role-reason]')?.textContent).toBe('Only an Owner can make someone Owner');
		// A greyed role cannot be chosen.
		(owner as HTMLElement).click();
		await view.html();
		expect(view.fixture.componentInstance.value()).toBe('BILLING');
		(admin as HTMLElement).click();
		await view.html();
		expect(view.fixture.componentInstance.value()).toBe('ADMIN');
		expect(view.element.querySelector('ul[role="listbox"]')).toBeNull();
	});

	it("shows a refusal as Bridge words it: \"Can't assign Billing\" and the reason", () => {
		const refusal = { problem: { status: 403, code: 'no-grant-above-held', heading: "Can't assign Billing", reason: "Admins can't grant: Manage billing", reasonWithKeys: "Admins can't grant: billing:manage", missing: ['billing:manage'] } };
		expect(assignRefusal(refusal)).toEqual({ heading: "Can't assign Billing", reason: "Admins can't grant: Manage billing" });
		expect(assignRefusal({ problem: { status: 403, code: 'privilege-missing' } })).toBeNull();
		expect(assignRefusal({ problem: null })).toBeNull();
		expect(assignRefusal(new Error('network'))).toBeNull();
		expect(assignRefusal(null)).toBeNull();
		for (const dialog of [edit, invite]) expect(dialog).toMatch(/<span class="bridge-team-refusal-heading">\{\{ refused\(\)!\.heading \}\}<\/span>\{\{ refused\(\)!\.reason \}\}/);
	});
});
