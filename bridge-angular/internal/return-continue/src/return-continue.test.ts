import { describe, expect, it } from 'vitest';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { render } from '../../../test/render';
import { LinkConfirm } from '@nebulr-group/bridge-angular/internal/link-confirm';
import { LinkGone } from '@nebulr-group/bridge-angular/internal/link-gone';
import { ReturnContinue } from './return-continue.component';

/** The three link screens of a sign-in, drawn: a caller's class and marker land on bridge-svelte's form element. */

@Component({
	imports: [ReturnContinue, LinkGone, LinkConfirm],
	template: `
		<bridge-return-continue [url]="'https://app.acme.test/back'" [class]="'held'" [style]="'color: red'" />
		<bridge-link-gone [heading]="'Sign in'" state="used" href="/auth/sign-in" class="gone" data-bridge-magic-link="used" />
		<bridge-link-confirm [heading]="null" [label]="'Sign in'" [onconfirm]="pressed" [busy]="true" />
	`,
})
class Page {
	presses = 0;
	readonly pressed = () => this.presses++;
}

describe('the link screens', () => {
	it("put the caller's class and style on the form, and say what each is", async () => {
		TestBed.resetTestingModule();
		const out = (await render(Page)).body;
		const wrappers = out.match(/<bridge-auth-form-wrapper[^>]*>/g) ?? [];
		expect(wrappers).toHaveLength(3);
		expect(wrappers[0]).toMatch(/class="held"/);
		expect(wrappers[0]).toMatch(/style="color: red;?"/);
		expect(wrappers[0]).toContain('data-bridge-return="continue"');
		expect(wrappers[1]).toMatch(/class="gone"/);
		expect(wrappers[1]).toContain('data-bridge-link="used"');
		expect(wrappers[2]).toContain('data-bridge-link="confirm"');
		// The holder elements do not take the class too.
		expect(out).not.toMatch(/<bridge-return-continue[^>]*class=/);
		expect(out).toContain('data-bridge-link-new');
		expect(out).toMatch(/data-bridge-link-confirm[^>]*disabled|disabled[^>]*data-bridge-link-confirm/);
		expect(out).toContain('data-bridge-spinner');
		expect(out).toContain('data-bridge-link-description');
	});
});
