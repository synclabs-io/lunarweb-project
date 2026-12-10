import { useEffect, useState } from "react";
import { useRegisterSW } from "virtual:pwa-register/react";

interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

function standalone() {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    Boolean((navigator as Navigator & { standalone?: boolean }).standalone)
  );
}

export function PwaControls() {
  const [online, setOnline] = useState(navigator.onLine);
  const [prompt, setPrompt] = useState<InstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(standalone);
  const [help, setHelp] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({ immediate: true });
  const ios =
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

  useEffect(() => {
    const connection = () => setOnline(navigator.onLine);
    const beforeInstall = (event: Event) => {
      event.preventDefault();
      setPrompt(event as InstallPromptEvent);
    };
    const onInstalled = () => {
      setInstalled(true);
      setPrompt(null);
      setHelp(false);
    };
    const display = window.matchMedia("(display-mode: standalone)");
    const onDisplayChange = () => setInstalled(standalone());
    window.addEventListener("online", connection);
    window.addEventListener("offline", connection);
    window.addEventListener("beforeinstallprompt", beforeInstall);
    window.addEventListener("appinstalled", onInstalled);
    display.addEventListener("change", onDisplayChange);
    return () => {
      window.removeEventListener("online", connection);
      window.removeEventListener("offline", connection);
      window.removeEventListener("beforeinstallprompt", beforeInstall);
      window.removeEventListener("appinstalled", onInstalled);
      display.removeEventListener("change", onDisplayChange);
    };
  }, []);

  async function install() {
    if (!prompt) {
      setHelp(true);
      return;
    }
    setBusy(true);
    setError("");
    try {
      await prompt.prompt();
      const choice = await prompt.userChoice;
      if (choice.outcome === "accepted") setInstalled(true);
    } catch {
      setError(
        "Не удалось установить приложение. Попробуйте через меню браузера.",
      );
    } finally {
      setPrompt(null);
      setBusy(false);
    }
  }
  async function update() {
    setBusy(true);
    setError("");
    try {
      await updateServiceWorker(true);
    } catch {
      setError("Не удалось обновить приложение. Повторите попытку позже.");
    } finally {
      setBusy(false);
    }
  }

  if (online && !needRefresh && (installed || (!prompt && !ios)) && !error)
    return null;
  return (
    <aside className="pwa-toolbar" aria-label="Приложение">
      {!online && (
        <p role="status">
          Нет подключения. Вход, загрузка документов и подписание требуют
          интернета.
        </p>
      )}
      {needRefresh && online && (
        <div className="pwa-message">
          <p role="status">
            Доступно обновление. Сохраните изменения перед обновлением.
          </p>
          <div className="pwa-actions">
            <button
              className="secondary"
              disabled={busy}
              onClick={() => setNeedRefresh(false)}
            >
              Позже
            </button>
            <button
              className="primary"
              disabled={busy}
              onClick={() => void update()}
            >
              Обновить
            </button>
          </div>
        </div>
      )}
      {!installed && online && (prompt || ios) && (
        <div className="pwa-message">
          <span>Кабинет на главном экране телефона</span>
          <button
            className="secondary"
            disabled={busy}
            onClick={() => void install()}
          >
            Установить приложение
          </button>
        </div>
      )}
      {help && !installed && (
        <div className="pwa-message">
          <p role="status">
            Откройте сайт в Safari: «Поделиться» → «На экран „Домой“» →
            «Добавить».
          </p>
          <button className="secondary" onClick={() => setHelp(false)}>
            Закрыть
          </button>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
    </aside>
  );
}
