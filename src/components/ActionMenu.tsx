/**
 * Menü nach langem Drücken: auf dem Handy als Blatt von unten (Vorschau oben, Aktionen darunter),
 * mit der Maus als kleines Menü an der Zeigerposition.
 */
import type { ComponentChildren } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { signal } from '@preact/signals';
import { BlobImage } from './BlobImage';

export type MenuItem = { label: string; icon: ComponentChildren; danger?: boolean; onSelect: () => void | Promise<void> };
export type MenuState = { title: string; sub?: string; thumb?: Blob; items: MenuItem[]; at: { x: number; y: number } | null };

export const actionMenu = signal<MenuState | null>(null);
export const openMenu = (m: MenuState) => (actionMenu.value = m);
const close = () => (actionMenu.value = null);
window.addEventListener('hashchange', close);

export function ActionMenuHost() {
  const m = actionMenu.value;
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!m) return;
    const back = document.activeElement as HTMLElement | null;
    box.current?.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const items = [...(box.current?.querySelectorAll<HTMLElement>('button') ?? [])];
        const i = items.indexOf(document.activeElement as HTMLElement);
        items[(i + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus();
        e.preventDefault();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      back?.focus?.({ preventScroll: true });
    };
  }, [m]);

  if (!m) return null;
  // mit der Maus: am Zeiger, aber im Fenster
  const style = m.at ? { left: `${Math.min(m.at.x, window.innerWidth - 248)}px`, top: `${Math.min(m.at.y, window.innerHeight - 56 * m.items.length - 24)}px` } : undefined;

  return (
    <div class={m.at ? 'tk-menu-layer is-pop' : 'tk-menu-layer'} onClick={close} onContextMenu={(e) => (e.preventDefault(), close())}>
      <div class="tk-menu" ref={box} role="menu" aria-label={m.title} style={style} onClick={(e) => e.stopPropagation()}>
        {!m.at && (
          <div class="tk-menu-head">
            {m.thumb && (
              <span class="tk-thumb">
                <BlobImage blob={m.thumb} />
              </span>
            )}
            <span>
              <strong>{m.title}</strong>
              {m.sub && <span class="tk-sub">{m.sub}</span>}
            </span>
          </div>
        )}
        <div class="tk-menu-items">
          {m.items.map((it) => (
            <button
              type="button"
              role="menuitem"
              key={it.label}
              class={it.danger ? 'is-danger' : undefined}
              onClick={() => {
                close();
                void it.onSelect();
              }}
            >
              <span>{it.label}</span>
              {it.icon}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
