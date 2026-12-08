/**
 * Mehrfachauswahl in der Belegliste, wie in One UI / Material: lange drücken startet sie, tippen wählt an und ab,
 * mit gehaltenem Finger (oder an den Auswahlkreisen) über die Zeilen wischen wählt einen ganzen Bereich.
 * „Zurück“ beendet sie. Zeilen erkennt das Modul an data-pick="<id>", in Seitenreihenfolge.
 */
import { signal } from '@preact/signals';
import { haptic } from './native';

/** null = keine Auswahl aktiv. */
export const selection = signal<ReadonlySet<number> | null>(null);
let anchor: number | null = null;

export function startSelection(ids: number[] = []) {
  selection.value = new Set(ids);
  anchor = ids[ids.length - 1] ?? null;
  // eigener Eintrag im Verlauf, damit „Zurück“ nur die Auswahl schließt; ohne Sprung der Scrollposition
  if (!history.state?.tkPick) {
    history.scrollRestoration = 'manual';
    history.pushState({ tkPick: true }, '');
  }
}

export function endSelection() {
  if (!selection.value) return;
  selection.value = null;
  drag = null;
  if (history.state?.tkPick) history.back();
}

window.addEventListener('popstate', () => {
  if (history.state?.tkPick) return;
  selection.value = null;
  history.scrollRestoration = 'auto';
});
window.addEventListener('hashchange', () => (selection.value = null));

const rows = () => [...document.querySelectorAll<HTMLElement>('[data-pick]')];
const rowIds = () => rows().map((el) => Number(el.dataset.pick));

/** base mit allem zwischen from und to an- (on) oder abgewählt. */
function withRange(base: ReadonlySet<number>, from: number, to: number, on: boolean) {
  const ids = rowIds();
  let a = ids.indexOf(from);
  const b = ids.indexOf(to);
  if (a < 0) a = b;
  const next = new Set(base);
  for (const id of ids.slice(Math.min(a, b), Math.max(a, b) + 1)) {
    if (on) next.add(id);
    else next.delete(id);
  }
  return next;
}

/** Tippen oder Klick auf eine Zeile; mit Umschalttaste der Bereich seit der letzten. */
export function toggleRow(id: number, range = false) {
  const cur = selection.value;
  if (!cur) return startSelection([id]);
  if (range && anchor != null) selection.value = withRange(cur, anchor, id, true);
  else {
    selection.value = withRange(cur, id, id, !cur.has(id));
    anchor = id;
  }
}

// ---------- Wischen über die Zeilen ----------

export type Press = { pointerId: number; x: number; y: number; touch: boolean };
type Drag = Press & { from: number; on: boolean; base: ReadonlySet<number>; over: number; startY: number; moved: boolean };
let drag: Drag | null = null;
let frame = 0;

/** Ab dieser Zeile bis zum Loslassen: alles dazwischen bekommt denselben Zustand wie die erste. */
export function dragSelect(press: Press, from: number) {
  const base = selection.value ?? new Set<number>();
  const on = !base.has(from);
  if (!selection.value) startSelection([from]);
  else selection.value = withRange(base, from, from, on);
  anchor = from;
  drag = { ...press, from, on, base, over: from, startY: press.y, moved: false };
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(autoScroll);
}

function extend() {
  if (!drag) return;
  const row = rows().find((el) => el.getBoundingClientRect().bottom > drag!.y) ?? rows().pop();
  const id = Number(row?.dataset.pick);
  if (!row || id === drag.over) return;
  drag.over = id;
  haptic(6);
  selection.value = withRange(drag.base, drag.from, id, drag.on);
}

function move(x: number, y: number) {
  if (!drag) return;
  drag.x = x;
  drag.y = y;
  drag.moved ||= Math.abs(y - drag.startY) > 12;
  if (drag.moved) extend();
}

/** Nahe am oberen oder unteren Rand läuft die Liste mit, je näher desto schneller. */
function autoScroll() {
  if (!drag) return;
  const top = 140;
  const bottom = window.innerHeight - 140;
  const speed = !drag.moved ? 0 : drag.y < top ? (drag.y - top) / 7 : drag.y > bottom ? (drag.y - bottom) / 7 : 0;
  if (speed) {
    window.scrollBy(0, Math.max(-20, Math.min(20, speed)));
    extend();
  }
  frame = requestAnimationFrame(autoScroll);
}

const stop = () => {
  drag = null;
  cancelAnimationFrame(frame);
};

// Finger über Touch-Ereignisse: die laufen auch weiter, wenn Android nach langem Drücken die Zeigerereignisse abbricht.
// Dauerhaft angemeldet und nicht passiv, sonst ließe sich das Scrollen mitten in der Geste nicht mehr verhindern.
document.addEventListener(
  'touchmove',
  (e) => {
    if (!drag?.touch) return;
    e.preventDefault();
    move(e.touches[0].clientX, e.touches[0].clientY);
  },
  { passive: false },
);
document.addEventListener('touchend', () => drag?.touch && stop());
document.addEventListener('touchcancel', () => drag?.touch && stop());
window.addEventListener('pointermove', (e) => drag && !drag.touch && e.pointerId === drag.pointerId && move(e.clientX, e.clientY));
window.addEventListener('pointerup', (e) => drag && !drag.touch && e.pointerId === drag.pointerId && stop());
