import { useState } from "react";
import type { FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { Brand, Notice } from "../components/ui";
import { errorMessage, usePortal } from "../lib/portal";

export const homeFor = (role: string) =>
  role === "admin"
    ? "/people"
    : role === "specialist"
      ? "/journal"
      : "/documents";
export function LoginPage({ serviceError = "" }: { serviceError?: string }) {
  const { login } = usePortal();
  const navigate = useNavigate();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      const session = await login(username.trim(), password);
      navigate(homeFor(session.role), { replace: true });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="login-shell">
      <section className="login-main">
        <Brand />
        <div className="login-form animate-enter">
          <h1>Вход в кабинет</h1>
          <p className="muted login-intro">
            Войдите, чтобы просмотреть назначенные документы и сроки
            ознакомления.
          </p>
          <form onSubmit={submit} className="fields" aria-busy={busy}>
            <label>
              Логин
              <input
                autoComplete="username"
                required
                value={username}
                onChange={(e) => {
                  setUsername(e.target.value);
                  setError("");
                }}
              />
            </label>
            <label>
              Пароль
              <input
                autoComplete="current-password"
                required
                type="password"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  setError("");
                }}
              />
            </label>
            {error || serviceError ? (
              <Notice error>{error || serviceError}</Notice>
            ) : (
              <p className="form-error invisible" aria-hidden="true">
                Проверьте логин и пароль.
              </p>
            )}
            <button
              className="primary login-button"
              type="submit"
              disabled={busy}
            >
              {busy ? "Входим…" : "Войти"}
              <svg
                width="24"
                height="24"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M9 2h11a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H9" />
                <path d="M2 12h12m-5-5 5 5-5 5" />
              </svg>
            </button>
          </form>
        </div>
        <footer className="login-footer">
          <p>Охрана труда и пожарная безопасность</p>
        </footer>
      </section>
      <aside className="login-art" aria-hidden="true">
        <svg className="login-route" viewBox="0 0 960 840" focusable="false">
          <path
            className="route-branch"
            d="M306 602 L413 746 Q447 792 493 758 L1920 -310"
          />
          <path
            className="route-line"
            d="M-960 -746 L80 694 Q118 744 173 702 L1920 -613"
          />
          <g className="route-stations">
            <circle cx="306" cy="602" r="15" />
            <circle cx="545" cy="422" r="20" />
            <circle cx="760" cy="260.3" r="15" />
          </g>
        </svg>
        <img
          className="transport-lockup"
          src="/assets/moscow-transport.svg"
          width="177"
          height="72"
          alt=""
        />
      </aside>
    </main>
  );
}
