import { useEffect } from 'preact/hooks';
import { signal } from '@preact/signals';
import { HudMenu, HudRow, OrbisHud, useMenuShortcut } from '../ui/hud/OrbisHud';
import { db } from '../lib/db';
import { resumePending } from '../lib/pipeline';
import { buildStations } from '../lib/stations';
import { geocodeAllowed, geocodeStations } from '../lib/geocode';
import { checkStationsOnline } from '../lib/osm';
import { isHidden, onVisibility } from '../lib/visibility';
import { route, go, navDir } from './router';
import { ActionMenuHost } from '../components/ActionMenu';
import { ToastHost } from '../components/Toast';
import { useLive } from './useLive';
import { pickPhotos, startCapture } from './capture';
import { ocr, ocrLabel } from './ocrStatus';
import { TkIcon } from './icons';
import { TabBar } from './TabBar';
import { backupBusy, loadBackup, saveBackup } from './backupActions';
import { Receipts } from '../routes/Receipts';
import { Review } from '../routes/Review';
import { Prices } from '../routes/Prices';
import { Stats } from '../routes/Stats';
import { Check } from '../routes/Check';
import { CaptureFlow } from '../routes/CaptureFlow';

const wide = () => window.matchMedia('(min-width: 720px)').matches;
const dense = window.matchMedia('(pointer: fine)').matches;
// Auf dem Desktop merkt sich die App, ob das Menü offen war; auf dem Handy startet es immer geschlossen.
const menuOpen = signal(wide() && localStorage.getItem('tanken.menu') !== 'closed');

function setMenu(open: boolean) {
  menuOpen.value = open;
  if (wide()) localStorage.setItem('tanken.menu', open ? 'open' : 'closed');
}

/** Auf dem Handy liegt das Menü über dem Inhalt: nach der Wahl wieder schließen. */
function navigate(path: string) {
  go(path);
  if (!wide()) setMenu(false);
}

export function App() {
  useMenuShortcut(() => setMenu(!menuOpen.value));
  const receipts = useLive(() => db.receipts.toArray()).value ?? [];
  const places = useLive(() => db.places.toArray()).value ?? [];

  // Offene Belege fortsetzen, sobald diese Instanz zum ersten Mal sichtbar ist
  useEffect(() => {
    let done = false;
    const resume = () => {
      if (done || isHidden()) return;
      done = true;
      void resumePending();
    };
    resume();
    return onVisibility(resume);
  }, []);

  // neue Tankstellen-Adressen nachschlagen, sobald erlaubt und online
  const allowed = geocodeAllowed.value;
  useEffect(() => {
    if (!allowed) return;
    const run = () => {
      if (isHidden()) return;
      void geocodeStations(buildStations(receipts, places));
      void checkStationsOnline();
    };
    run();
    window.addEventListener('online', run);
    const off = onVisibility(run);
    return () => {
      window.removeEventListener('online', run);
      off();
    };
  }, [allowed, receipts.length, receipts.map((r) => r.updatedAt).join()]);

  const r = route.value;
  const toReview = receipts.filter((x) => x.status === 'draft').length;
  const page = r.name === 'receipt' || r.name === 'check' ? 'receipts' : r.name;

  return (
    <div class="tk" data-route={r.name} data-menu={menuOpen.value ? 'open' : 'closed'}>
      <OrbisHud project="tanken" fixed open={menuOpen.value} onOpenChange={setMenu}>
        <HudMenu label="Tanken" dense={dense}>
          <HudRow icon={<TkIcon name="receipt" />} title="Belege" note={toReview ? `${toReview} zu prüfen` : undefined} page current={page === 'receipts'} onClick={() => navigate('/')} />
          <HudRow icon={<TkIcon name="price" />} title="Preise" page current={page === 'prices'} onClick={() => navigate('/preise')} />
          <HudRow icon={<TkIcon name="chart" />} title="Statistik" page current={page === 'stats'} onClick={() => navigate('/statistik')} />
          <h2>Beleg hinzufügen</h2>
          <HudRow icon={<TkIcon name="pump" />} title="Beleg fotografieren" onClick={() => { if (!wide()) setMenu(false); startCapture(); }} />
          <HudRow icon={<TkIcon name="photos" />} title="Aus Fotos wählen" onClick={() => pickPhotos('gallery')} />
          <p title={ocr.value.error}>{ocrLabel(ocr.value)}</p>
          {/* Sichern und Einlesen ganz unten im Menü */}
          <div class="tk-menu-foot">
            <h2>Daten</h2>
            <HudRow icon={<TkIcon name="download" />} title={backupBusy.value ? 'Wird gesichert …' : 'Alles sichern'} note="Belege und Fotos als ZIP" onClick={() => void saveBackup()} />
            <HudRow icon={<TkIcon name="upload" />} title="Sicherung einlesen" note="Ergänzt, löscht nichts" onClick={loadBackup} />
          </div>
        </HudMenu>
      </OrbisHud>
      <main class="tk-main">
        <div class="tk-view" key={r.name === 'receipt' ? `receipt-${r.id}` : r.name} data-nav={navDir.peek()}>
          {r.name === 'receipt' ? <Review id={r.id} /> : r.name === 'check' ? <Check id={r.id} /> : r.name === 'prices' ? <Prices /> : r.name === 'stats' ? <Stats /> : <Receipts />}
        </div>
      </main>
      <TabBar badge={toReview} />
      <CaptureFlow />
      <ActionMenuHost />
      <ToastHost />
    </div>
  );
}
