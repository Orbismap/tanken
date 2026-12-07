import { liveQuery } from 'dexie';
import { useEffect, useState } from 'preact/hooks';

/** Ergebnis einer Dexie-Abfrage, das sich bei jeder Änderung der Daten aktualisiert. `loaded` unterscheidet „lädt“ von „gibt es nicht“. */
export function useLive<T>(query: () => Promise<T>, deps: unknown[] = []): { value: T | undefined; loaded: boolean } {
  const [state, setState] = useState<{ value: T | undefined; loaded: boolean }>({ value: undefined, loaded: false });
  useEffect(() => {
    const sub = liveQuery(query).subscribe({
      next: (value) => setState({ value, loaded: true }),
      error: (e) => console.error(e),
    });
    return () => sub.unsubscribe();
  }, deps);
  return state;
}
