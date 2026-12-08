import { liveQuery, type Subscription } from 'dexie';
import { useEffect, useState } from 'preact/hooks';
import { isHidden, onVisibility } from '../lib/visibility';

/** Ergebnis einer Dexie-Abfrage, das sich bei jeder Änderung der Daten aktualisiert. `loaded` unterscheidet „lädt“ von „gibt es nicht“. */
export function useLive<T>(query: () => Promise<T>, deps: unknown[] = []): { value: T | undefined; loaded: boolean } {
  const [state, setState] = useState<{ value: T | undefined; loaded: boolean }>({ value: undefined, loaded: false });
  useEffect(() => {
    let sub: Subscription | null = null;
    // Nur solange sichtbar: sonst fragt jede Instanz im Hintergrund bei jeder Änderung mit (siehe lib/visibility)
    const sync = () => {
      if (isHidden()) {
        sub?.unsubscribe();
        sub = null;
      } else
        sub ??= liveQuery(query).subscribe({
          next: (value) => setState({ value, loaded: true }),
          error: (e) => console.error(e),
        });
    };
    sync();
    const off = onVisibility(sync);
    return () => {
      off();
      sub?.unsubscribe();
    };
  }, deps);
  return state;
}
