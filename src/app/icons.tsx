/** Icons, die nur Tanken braucht, im Raster und Strich des Orbis-Sets (src/ui/icons). */
const PATHS = {
  receipt: 'M5 2.75h10v14.5l-1.67-1.25-1.66 1.25L10 16l-1.67 1.25L6.67 16 5 17.25zM7.75 6.5h4.5M7.75 9.5h4.5M7.75 12.5h2.5',
  price: 'M3.5 10.6V4.25a.75.75 0 0 1 .75-.75h6.35l6 6a1 1 0 0 1 0 1.42l-5.18 5.18a1 1 0 0 1-1.42 0zM7.25 6.5h.01',
  chart: 'M3 16.5h14M5.5 13.5V10M9 13.5V5.5M12.5 13.5v-5M16 13.5V3.5',
  pump: 'M4 16.5V4.5A1.5 1.5 0 0 1 5.5 3h5A1.5 1.5 0 0 1 12 4.5v12M3 16.5h10M6 6h4v3H6zM12 8h1.5a1 1 0 0 1 1 1v4.5a1 1 0 0 0 2 0V7l-2-2',
  photos: 'M3.5 5.5h10a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1h-10a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1zM5.5 3.5h11a1 1 0 0 1 1 1v9M2.5 13l3.5-3.5 3 3 2-2 3.5 3.5',
  star: 'M10 2.75l2.2 4.6 5.05.65-3.7 3.5.95 5-4.5-2.45-4.5 2.45.95-5-3.7-3.5 5.05-.65z',
  pen: 'M12.75 4.25l3 3L8 15H5v-3zM10.75 6.25l3 3',
  backspace: 'M7.25 4.5h9.25a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H7.25L2.5 10zM10 7.75l4.5 4.5M14.5 7.75L10 12.25',
  back: 'M12.5 4.5L7 10l5.5 5.5',
  close: 'M5 5l10 10M15 5L5 15',
  check: 'M4.5 10.5l3.5 3.5 7.5-8',
  download: 'M10 3.5v9M6.25 8.75L10 12.5l3.75-3.75M4 14.5v1a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1v-1',
  upload: 'M10 12.5v-9M6.25 7.25L10 3.5l3.75 3.75M4 14.5v1a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1v-1',
  camera: 'M3.5 6.5h3l1.5-2h4l1.5 2h3a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1h-13a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1zM10 13.75a2.75 2.75 0 1 0 0-5.5 2.75 2.75 0 0 0 0 5.5z',
} as const;

export type TkIconName = keyof typeof PATHS;

export function TkIcon({ name, size = 20, filled = false, class: cls }: { name: TkIconName; size?: number; filled?: boolean; class?: string }) {
  return (
    <svg class={cls ? `icon ${cls}` : 'icon'} width={size} height={size} viewBox="0 0 20 20" fill={filled ? 'currentColor' : 'none'} stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
      <path d={PATHS[name]} />
    </svg>
  );
}
