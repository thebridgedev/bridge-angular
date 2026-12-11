/**
 * Small stores with one contract, `subscribe(listener) => stop`: the contract auth-core's own stores
 * (`bridge.session`, `bridge.flags`, `bridge.flags.status`, `bridge.live.status`) already follow. The package's
 * framework-free logic (`core/`) is written on these, as bridge-svelte's is on Svelte's stores, so it is the same
 * logic; components read them as Angular signals (`watch()` in `angular/signals.ts`).
 *
 * The semantics are Svelte's: a store calls a new listener at once with its value; a store with a `start` function
 * starts on its first listener and stops after its last; `derived` follows its sources only while it has listeners.
 */

export type Subscriber<T> = (value: T) => void;
export type Unsubscriber = () => void;
export type Updater<T> = (value: T) => T;
export type StartStopNotifier<T> = (set: (value: T) => void, update: (fn: Updater<T>) => void) => void | (() => void);

export interface Readable<T> {
	subscribe(run: Subscriber<T>, invalidate?: () => void): Unsubscriber;
}

export interface Writable<T> extends Readable<T> {
	set(value: T): void;
	update(updater: Updater<T>): void;
}

/** Anything with a `subscribe` that hands back a stop function, such as auth-core's stores. */
export interface Subscribable<T> {
	subscribe(run: (value: T) => void): () => void;
}

function safeNotEqual(a: unknown, b: unknown): boolean {
	// eslint-disable-next-line no-self-compare
	return a != a ? b == b : a !== b || (a !== null && typeof a === 'object') || typeof a === 'function';
}

const queue: Array<[Subscriber<unknown>, unknown]> = [];

export function writable<T>(value: T, start: StartStopNotifier<T> = () => undefined): Writable<T> {
	let stop: (() => void) | null = null;
	const subscribers = new Set<[Subscriber<T>, () => void]>();

	function set(next: T): void {
		if (!safeNotEqual(value, next)) return;
		value = next;
		if (stop === null) return;
		const runQueue = queue.length === 0;
		for (const [run, invalidate] of subscribers) {
			invalidate();
			queue.push([run as Subscriber<unknown>, value]);
		}
		if (runQueue) {
			for (let i = 0; i < queue.length; i++) queue[i][0](queue[i][1]);
			queue.length = 0;
		}
	}

	function update(fn: Updater<T>): void {
		set(fn(value));
	}

	function subscribe(run: Subscriber<T>, invalidate: () => void = () => undefined): Unsubscriber {
		const subscriber: [Subscriber<T>, () => void] = [run, invalidate];
		subscribers.add(subscriber);
		if (subscribers.size === 1) stop = start(set, update) || (() => undefined);
		run(value);
		return () => {
			subscribers.delete(subscriber);
			if (subscribers.size === 0 && stop !== null) {
				stop();
				stop = null;
			}
		};
	}

	return { set, update, subscribe };
}

export function readable<T>(value: T, start?: StartStopNotifier<T>): Readable<T> {
	return { subscribe: writable(value, start).subscribe };
}

type Stores = Readable<any> | readonly [Readable<any>, ...Array<Readable<any>>] | ReadonlyArray<Readable<any>>;
type StoresValues<S> = S extends Readable<infer U> ? U : { [K in keyof S]: S[K] extends Readable<infer U> ? U : never };

export function derived<S extends Stores, T>(stores: S, fn: (values: StoresValues<S>, set: (value: T) => void, update: (fn: Updater<T>) => void) => Unsubscriber | void, initial?: T): Readable<T>;
export function derived<S extends Stores, T>(stores: S, fn: (values: StoresValues<S>) => T, initial?: T): Readable<T>;
export function derived<T>(stores: Stores, fn: (...args: any[]) => any, initial?: T): Readable<T> {
	const single = !Array.isArray(stores);
	const list: ReadonlyArray<Readable<unknown>> = single ? [stores as Readable<unknown>] : (stores as ReadonlyArray<Readable<unknown>>);
	if (list.length === 0) throw new Error('derived() expects stores as input, got none');
	const auto = fn.length < 2;
	return readable(initial as T, (set, update) => {
		let started = false;
		const values: unknown[] = [];
		let pending = 0;
		let cleanup: (() => void) | null = null;
		const sync = () => {
			if (pending) return;
			cleanup?.();
			const result = fn(single ? values[0] : values, set, update);
			if (auto) set(result as T);
			else cleanup = typeof result === 'function' ? (result as () => void) : null;
		};
		const unsubscribers = list.map((store, i) =>
			store.subscribe(
				(value) => {
					values[i] = value;
					pending &= ~(1 << i);
					if (started) sync();
				},
				() => {
					pending |= 1 << i;
				},
			),
		);
		started = true;
		sync();
		return function stop() {
			for (const unsubscribe of unsubscribers) unsubscribe();
			cleanup?.();
			started = false;
		};
	});
}

/** A store's value now. */
export function get<T>(store: Subscribable<T> | Readable<T>): T {
	let value: T | undefined;
	(store as Readable<T>).subscribe((v) => (value = v))();
	return value as T;
}
