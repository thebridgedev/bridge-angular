/**
 * The stores as Angular signals. bridge-svelte's stores are Svelte stores (`$session`); here every one is an Angular
 * signal (`session()` in a template or a `computed`) that keeps the store's `subscribe`, so code that follows a store
 * still can.
 */
import { DestroyRef, computed, inject, signal, untracked, type Signal, type WritableSignal } from '@angular/core';
import type { Readable } from './store.js';

/** A store read as an Angular signal: call it for the value; `subscribe` follows it as a store. */
export type BridgeSignal<T> = Signal<T> & Readable<T>;

/** The component (or service) being made, when there is one: its end stops what it started. */
function currentDestroyRef(): DestroyRef | null {
	try {
		return inject(DestroyRef, { optional: true });
	} catch {
		// Not in an injection context: a store made at module level lives as long as the page.
		return null;
	}
}

/**
 * A store as a signal. The store is followed from the first read on: a store that fetches (a resource) fetches when
 * first shown, as with Svelte. Made while a component is created, it stops with the component; made anywhere else, it
 * follows for as long as the page is open.
 */
export function storeSignal<T>(store: Readable<T>): BridgeSignal<T> {
	const destroyRef = currentDestroyRef();
	let state: WritableSignal<T> | null = null;
	let stop: (() => void) | null = null;
	let ended = false;
	destroyRef?.onDestroy(() => {
		ended = true;
		stop?.();
		stop = null;
	});
	const start = (): WritableSignal<T> => {
		let latest: T | undefined;
		let ready = false;
		let made: WritableSignal<T> | null = null;
		stop = untracked(() =>
			store.subscribe((value) => {
				if (!ready) latest = value;
				// A store can change while another signal is being read (one store starting another): written outside it.
				else untracked(() => made?.set(value));
			}),
		);
		made = signal(latest as T, { equal: () => false });
		ready = true;
		if (ended) {
			stop();
			stop = null;
		}
		return made;
	};
	const read = computed(() => {
		if (state === null) state = start();
		return state();
	}, { equal: () => false });
	return Object.assign(read, { subscribe: store.subscribe }) as BridgeSignal<T>;
}
