/**
 * Untere Leiste fürs Handy, nach iOS 26 (schwebende Glaskapsel, Aktion als eigener Kreis daneben) und One UI
 * (große Ziele unten, Beschriftung unter dem Symbol). Auf breiten Fenstern übernimmt das Orbis-Menü.
 */
import { route, go } from './router';
import { adding, startCapture } from './capture';
import { selection } from './selection';
import { TkIcon, type TkIconName } from './icons';

const TABS: { page: 'receipts' | 'prices' | 'stats'; path: string; icon: TkIconName; label: string }[] = [
  { page: 'receipts', path: '/', icon: 'receipt', label: 'Belege' },
  { page: 'prices', path: '/preise', icon: 'price', label: 'Preise' },
  { page: 'stats', path: '/statistik', icon: 'chart', label: 'Statistik' },
];

export function TabBar({ badge }: { badge: number }) {
  const r = route.value;
  // beim Prüfen eines Belegs gehört der untere Rand der Speichern-Leiste
  // und während einer Auswahl deren Aktionen
  if (r.name === 'receipt' || r.name === 'check' || selection.value) return null;

  return (
    <div class="tk-tabbar">
      <nav class="tk-tabs" aria-label="Bereiche">
        {TABS.map((t) => {
          const on = r.name === t.page;
          return (
            <a
              key={t.page}
              class="tk-tab"
              href={`#${t.path}`}
              aria-current={on ? 'page' : undefined}
              onClick={(e) => {
                e.preventDefault();
                if (on) window.scrollTo({ top: 0, behavior: 'smooth' });
                else go(t.path);
              }}
            >
              <span class="tk-tab-icon">
                <TkIcon name={t.icon} size={22} />
                {t.page === 'receipts' && badge > 0 && (
                  <span class="tk-tab-badge" aria-label={`${badge} zu prüfen`}>
                    {badge > 9 ? '9+' : badge}
                  </span>
                )}
              </span>
              <span class="tk-tab-label">{t.label}</span>
            </a>
          );
        })}
      </nav>
      <button type="button" class="tk-tab-action" aria-label="Beleg fotografieren" onClick={startCapture} disabled={adding.value}>
        <TkIcon name="pump" size={24} />
      </button>
    </div>
  );
}
