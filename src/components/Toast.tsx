import { toastState } from '../app/toast';

export function ToastHost() {
  const t = toastState.value;
  return (
    <div class="tk-toast-host" aria-live="polite">
      {t && (
        <div class="tk-toast" key={t.id} role="status">
          <span>{t.text}</span>
          {t.action && (
            <button
              type="button"
              onClick={() => {
                toastState.value = null;
                void t.action!.run();
              }}
            >
              {t.action.label}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
