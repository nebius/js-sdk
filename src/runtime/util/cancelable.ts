/**
 * Provides cancellation guards and timeouts for asynchronous SDK runtime work.
 *
 * Use {@link Cancelable} to cancel several registered operations together. Use
 * {@link withTimeout} when only a deadline is needed. These helpers reject
 * their returned promises, but they cannot stop arbitrary source promises.
 *
 * {@link CancelableSleep} and {@link sleep} provide individually cancellable delays.
 *
 * @packageDocumentation
 */

/** Reports that a {@link Cancelable} operation was canceled. */
export class CancelError extends Error {
  /** Creates a new cancel error. */
  constructor() {
    super('canceled');
    this.name = 'CancelError';
  }
}

/** Reports that {@link withTimeout} reached its deadline. */
export class TimeoutError extends Error {
  /** Creates a new timeout error. */
  constructor() {
    super('Deadline exceeded');
    this.name = 'TimeoutError';
  }
}

/**
 * Coordinates cancellation for several waits and promises.
 *
 * One instance is a one-way lifecycle. After {@link cancel} runs,
 * {@link Cancelable.isCanceled} stays `true`; create a new instance for later
 * work. Cancellation rejects registered operations with {@link CancelError}.
 * It does not stop the underlying work of a promise passed to {@link guard}.
 *
 * @example
 * ```ts
 * import {
 *   Cancelable,
 *   CancelError,
 * } from '@nebius/js-sdk/runtime/util/cancelable';
 *
 * const cancellation = new Cancelable();
 * const work = cancellation.guard(new Promise<string>(() => {}));
 * cancellation.cancel();
 *
 * try {
 *   await work;
 * } catch (error) {
 *   if (error instanceof CancelError) {
 *     // The caller requested cancellation.
 *   }
 * }
 * ```
 */
export class Cancelable {
  private _isCanceled = false;
  private timers = new Set<NodeJS.Timeout>();
  private cancelWaiters = new Set<(reason?: CancelError) => void>();

  /**
   * Cancels registered operations and clears their delay timers.
   *
   * Calling this method more than once is safe.
   */
  cancel() {
    this._isCanceled = true;
    this.timers.forEach(clearTimeout);
    this.timers.clear();
    this.cancelWaiters.forEach((rej) => rej(new CancelError()));
    this.cancelWaiters.clear();
  }

  /** Returns whether {@link cancel} has been called. */
  get isCanceled() {
    return this._isCanceled;
  }

  /**
   * Waits for a duration or rejects with {@link CancelError} after cancellation.
   *
   * The timer does not keep a Node.js process alive.
   */
  sleep(ms: number): Promise<void> {
    if (this._isCanceled) return Promise.reject(new CancelError());
    return new Promise((resolve, reject) => {
      const handle = setTimeout(() => {
        if (this._isCanceled) {
          reject(new CancelError());
        } else {
          this.timers.delete(handle);
          this.cancelWaiters.delete(reject);
          resolve();
        }
      }, ms);
      handle.unref?.();
      this.timers.add(handle);
      this.cancelWaiters.add(reject);
    });
  }

  /**
   * Rejects the returned promise when this instance is canceled.
   *
   * The source promise continues to run because JavaScript promises do not
   * have a general cancellation operation.
   */
  guard<T>(promise: PromiseLike<T>): Promise<T> {
    if (this._isCanceled) return Promise.reject(new CancelError());
    let resolver: (value: void | PromiseLike<void>) => void;
    let rejector: (reason?: unknown) => void;
    const guarder = new Promise<void>((resolve, reject) => {
      resolver = resolve;
      rejector = reject;
    });
    this.cancelWaiters.add(rejector!);
    return new Promise<T>((resolveMain, rejectMain) =>
      Promise.race([promise, guarder]).then(
        (v) => {
          this.cancelWaiters.delete(rejector!);
          if (this._isCanceled) {
            rejectMain(new CancelError());
          } else {
            resolveMain(v as T);
            try {
              resolver!();
            } catch {} // mute in case already resolved/rejected
          }
        },
        (reason) => {
          this.cancelWaiters.delete(rejector!);
          rejectMain(reason);
          try {
            rejector!(reason);
          } catch {} // mute in case already resolved/rejected
        },
      ),
    );
  }

  /**
   * Applies both this instance's cancellation and a timeout to a promise.
   *
   * Neither condition stops the source promise.
   */
  withTimeout<T>(promise: PromiseLike<T>, ms: number): Promise<T> {
    return withTimeout(this.guard(promise), ms);
  }
}

/**
 * Runs a callback after a delay in milliseconds without keeping Node.js alive.
 * Returns a function that cancels the current timer, including any later chunk.
 * @internal
 */
export function scheduleUnrefTimeout(callback: () => void, ms: number): () => void {
  // Node converts larger delays to one millisecond. Keep the deadline across chunks.
  const maxTimerMs = 2_147_483_647;
  const longDelay = Number.isFinite(ms) && ms > maxTimerMs;
  const deadline = performance.now() + ms;
  let handle: NodeJS.Timeout;
  const schedule = (remaining: number) => {
    handle = setTimeout(
      () => {
        const left = deadline - performance.now();
        if (longDelay && left > 0) schedule(left);
        else callback();
      },
      longDelay ? Math.min(remaining, maxTimerMs) : remaining,
    );
    handle.unref?.();
  };
  schedule(ms);
  return () => clearTimeout(handle);
}

/**
 * Rejects with {@link TimeoutError} if a promise does not settle in time.
 *
 * The source promise continues to run after a timeout. Its later result is
 * ignored.
 *
 * @example
 * ```ts
 * import { withTimeout } from '@nebius/js-sdk/runtime/util/cancelable';
 *
 * const source = new Promise<string>((resolve) => {
 *   setTimeout(() => resolve('ready'), 10);
 * });
 * const result = await withTimeout(source, 5_000);
 * ```
 */
export function withTimeout<T>(promise: PromiseLike<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const cancel = scheduleUnrefTimeout(() => reject(new TimeoutError()), ms);
    return Promise.resolve(promise).then(
      (result) => {
        cancel();
        resolve(result);
      },
      (err) => {
        cancel();
        reject(err);
      },
    );
  });
}

/**
 * Represents a delay that the caller can cancel.
 *
 * Awaiting a canceled delay rejects with {@link CancelError}. Canceling a delay
 * after it has completed has no effect.
 *

 */
export class CancelableSleep extends Promise<void> {
  static get [Symbol.species](): PromiseConstructor {
    return Promise;
  }
  private handle: NodeJS.Timeout | null = null;
  private rejector: (reason?: CancelError) => void = () => {};
  /** Creates a delay in milliseconds. Its timer does not keep Node.js alive. */
  constructor(ms: number) {
    let resolver!: (value: void | PromiseLike<void>) => void;
    let rejector!: (reason?: CancelError) => void;
    super((resolve, reject) => {
      resolver = resolve;
      rejector = reject;
    });
    this.rejector = rejector;
    this.handle = setTimeout(() => {
      this.handle = null;
      resolver();
    }, ms);
    this.handle.unref?.();
  }
  /** Cancels a pending delay. */
  cancel() {
    if (this.handle) {
      clearTimeout(this.handle);
      this.handle = null;
      this.rejector(new CancelError());
    }
  }
}

/**
 * Returns a cancellable delay.
 *
 * `setCancel` receives the cancellation function immediately. This is useful
 * when an API must expose cancellation separately from its returned promise.
 *

 */
export function sleep(ms: number, setCancel?: (cancel: () => void) => void): CancelableSleep {
  const sleeper = new CancelableSleep(ms);
  setCancel?.(() => sleeper.cancel());
  return sleeper;
}
