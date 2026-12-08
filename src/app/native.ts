/**
 * Kleinigkeiten, damit sich die Web-App wie eine App anfühlt: kein Zoomen der Seite, kurzes Vibrieren als Rückmeldung,
 * Gesten für Listenzeilen (lange drücken = Menü, nach links wischen = löschen).
 */
import { useRef } from 'preact/hooks';
import type { Press } from './selection';

/**
 * Zwei-Finger-Zoom der ganzen Seite abfangen. Viewport-Angabe und touch-action reichen nicht: Samsung Internet
 * zoomt trotzdem. Die Karte zoomt weiter, sie wertet die Berührungen selbst aus.
 */
export function blockPageZoom() {
  document.addEventListener('touchmove', (e) => e.touches.length > 1 && e.preventDefault(), { passive: false });
}

/** Kurzes Antippen des Vibrationsmotors (Android); auf iOS ohne Wirkung. */
export function haptic(ms = 10) {
  try {
    navigator.vibrate?.(ms);
  } catch {
    /* nicht erlaubt: egal */
  }
}

const HOLD_MS = 450;
const MOVE_TOLERANCE = 8;
const SWIPE_ARM = 96;

type Point = { x: number; y: number };

// Solange eine Zeile seitlich gezogen wird, darf der Browser die Berührung nicht übernehmen. touch-action allein
// reicht nicht überall (Samsung Internet), und mitten in der Geste angemeldet käme der Zuhörer zu spät.
let sliding = false;
document.addEventListener('touchmove', (e) => sliding && e.cancelable && e.preventDefault(), { passive: false });

const pressOf = (e: PointerEvent): Press => ({ pointerId: e.pointerId, x: e.clientX, y: e.clientY, touch: e.pointerType !== 'mouse' });

/**
 * Gesten für eine Zeile. Lange drücken (oder Rechtsklick, Kontextmenü-Taste) ruft onMenu auf: `at` ist die
 * Zeigerposition bei der Maus und null bei Finger und Tastatur, `press` die laufende Berührung, falls es eine gibt.
 * Mit onSwipe lässt sich die Zeile nach links wegwischen. grab darf eine Berührung gleich selbst übernehmen.
 * Der Tipp danach wird geschluckt, damit kein Link aufgeht.
 */
export function useRowGestures({
  onMenu,
  onSwipe,
  grab,
}: {
  onMenu: (at: Point | null, press: Press | null) => void;
  onSwipe?: () => void;
  grab?: (e: PointerEvent, press: Press) => boolean;
}) {
  const ref = useRef<HTMLElement>(null);
  const s = useRef<{ start: Point; timer: number; long: boolean; swiping: boolean; armed: boolean; press: Press } | null>(null);
  const swallow = useRef(false);

  const reset = (el: HTMLElement | null) => {
    el?.classList.remove('is-holding');
    el?.parentElement?.removeAttribute('data-swipe');
  };
  const slide = (el: HTMLElement, dx: number, animate: boolean) => {
    el.style.transition = animate ? 'transform 220ms var(--ease)' : 'none';
    el.style.transform = dx ? `translateX(${dx}px)` : '';
  };

  return {
    ref,
    onPointerDown(e: PointerEvent) {
      if (e.button !== 0) return;
      swallow.current = false;
      const el = ref.current!;
      const press = pressOf(e);
      if (grab?.(e, press)) {
        s.current = null;
        swallow.current = true;
        return;
      }
      const start = { x: e.clientX, y: e.clientY };
      const timer = window.setTimeout(() => {
        if (!s.current || s.current.swiping) return;
        s.current.long = true;
        swallow.current = true;
        el.classList.remove('is-holding');
        haptic(12);
        onMenu(press.touch ? null : start, press);
      }, HOLD_MS);
      s.current = { start, timer, long: false, swiping: false, armed: false, press };
      if (press.touch) el.classList.add('is-holding');
    },
    onPointerMove(e: PointerEvent) {
      const st = s.current;
      if (!st || st.long) return;
      const dx = e.clientX - st.start.x;
      const dy = e.clientY - st.start.y;
      const el = ref.current!;
      if (!st.swiping) {
        if (Math.hypot(dx, dy) < MOVE_TOLERANCE) return;
        clearTimeout(st.timer);
        el.classList.remove('is-holding');
        if (!onSwipe || dx > 0 || Math.abs(dx) < Math.abs(dy) * 1.5) {
          s.current = null;
          return;
        }
        st.swiping = true;
        sliding = true;
        swallow.current = true;
        el.setPointerCapture(st.press.pointerId);
        el.parentElement?.setAttribute('data-swipe', '');
      }
      const x = Math.min(0, dx);
      slide(el, x, false);
      const armed = -x > SWIPE_ARM;
      if (armed !== st.armed) {
        st.armed = armed;
        if (armed) haptic(8);
        el.parentElement?.toggleAttribute('data-armed', armed);
      }
    },
    onPointerUp() {
      sliding = false;
      const st = s.current;
      s.current = null;
      const el = ref.current;
      if (!st || !el) return;
      clearTimeout(st.timer);
      reset(el);
      if (!st.swiping) return;
      if (st.armed && onSwipe) {
        slide(el, -el.offsetWidth, true);
        window.setTimeout(onSwipe, 200);
      } else slide(el, 0, true);
      el.parentElement?.removeAttribute('data-armed');
    },
    onPointerCancel() {
      sliding = false;
      const st = s.current;
      s.current = null;
      if (st) clearTimeout(st.timer);
      const el = ref.current;
      if (!el) return;
      reset(el);
      if (st?.swiping) slide(el, 0, true);
      el.parentElement?.removeAttribute('data-armed');
    },
    onContextMenu(e: MouseEvent) {
      e.preventDefault();
      // Android meldet langes Drücken auch so; dann ist das Menü schon offen
      if (s.current?.long || swallow.current) return;
      const press = s.current?.press ?? null;
      if (s.current) clearTimeout(s.current.timer);
      s.current = null;
      ref.current?.classList.remove('is-holding');
      swallow.current = true;
      onMenu(!press?.touch && (e.clientX || e.clientY) ? { x: e.clientX, y: e.clientY } : null, press);
    },
    onClickCapture(e: MouseEvent) {
      if (!swallow.current) return;
      swallow.current = false;
      e.preventDefault();
      e.stopPropagation();
    },
  };
}
