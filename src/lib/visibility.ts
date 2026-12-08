/**
 * Tanken kann mehrfach offen sein (installierte App und Browser-Tabs), alle teilen sich eine Datenbank. Android friert
 * Instanzen im Hintergrund ein; passiert das mitten in einem Zugriff, bleibt dessen Sperre liegen und auch die sichtbare
 * App bekommt keine Daten mehr, selbst nach dem Neuladen. Deshalb: wer nicht sichtbar ist, fängt nichts Neues an.
 */
export const isHidden = () => document.visibilityState === 'hidden';

/** Ruft fn bei jedem Wechsel zwischen sichtbar und verborgen; gibt das Abmelden zurück. */
export function onVisibility(fn: () => void) {
  document.addEventListener('visibilitychange', fn);
  return () => document.removeEventListener('visibilitychange', fn);
}
