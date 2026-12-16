import type { ReactiveController, ReactiveControllerHost } from 'lit';
import type { StoreApi } from 'zustand/vanilla';

function shallowEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || a === null || typeof b !== 'object' || b === null) {
    return false;
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!Object.is(a[i], b[i])) return false;
    }
    return true;
  }
  const keysA = Object.keys(a as Record<string, unknown>);
  const keysB = Object.keys(b as Record<string, unknown>);
  if (keysA.length !== keysB.length) return false;
  for (const key of keysA) {
    if (
      !Object.prototype.hasOwnProperty.call(b, key) ||
      !Object.is((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key])
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Binds a Lit component to a Zustand vanilla store using a memoized slice selector,
 * preventing unnecessary re-renders when unrelated store fields change.
 */
export class StoreController<TState, TSlice> implements ReactiveController {
  private unsubscribe?: () => void;
  public value: TSlice;

  constructor(
    private readonly host: ReactiveControllerHost,
    private readonly store: StoreApi<TState>,
    private readonly selector: (state: TState) => TSlice
  ) {
    this.value = selector(store.getState());
    host.addController(this);
  }

  hostConnected(): void {
    this.value = this.selector(this.store.getState());
    this.unsubscribe = this.store.subscribe((nextState) => {
      const nextSlice = this.selector(nextState);
      if (!shallowEqual(this.value, nextSlice)) {
        this.value = nextSlice;
        this.host.requestUpdate();
      }
    });
  }

  hostDisconnected(): void {
    this.unsubscribe?.();
    this.unsubscribe = undefined;
  }
}
