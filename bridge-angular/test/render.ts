/**
 * bridge-svelte's component tests render with `render(Component, { props })` from `svelte/server` and read the HTML.
 * This is the same for an Angular component: made in a zoneless TestBed with the inputs given, settled, and read.
 */
import { type Type } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

export interface Rendered<T> {
	readonly fixture: ComponentFixture<T>;
	readonly element: HTMLElement;
	/** The HTML inside the component's element. */
	readonly body: string;
	/** Settles again (after an input or a store changed) and reads the HTML anew. */
	html(): Promise<string>;
}

export async function render<T>(component: Type<T>, options: { props?: Record<string, unknown> } = {}): Promise<Rendered<T>> {
	TestBed.configureTestingModule({ imports: [component], providers: [provideRouter([])] });
	const fixture = TestBed.createComponent(component);
	for (const [name, value] of Object.entries(options.props ?? {})) fixture.componentRef.setInput(name, value);
	fixture.detectChanges();
	await fixture.whenStable();
	const element = fixture.nativeElement as HTMLElement;
	return {
		fixture,
		element,
		body: clean(element.innerHTML),
		async html() {
			fixture.detectChanges();
			await fixture.whenStable();
			return clean(element.innerHTML);
		},
	};
}

/** Angular's comment anchors (`<!--container-->`) out, so the HTML reads like bridge-svelte's. */
function clean(html: string): string {
	return html.replace(/<!--[\s\S]*?-->/g, '');
}

/** The source of a component (its .ts and .html, when it has one), for the tests that read bridge-svelte's sources. */
export { componentSource } from './source';
