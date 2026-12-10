import { lazy, Suspense, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import {
  Navigate,
  NavLink,
  Outlet,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from "react-router-dom";
import { Brand, Notice } from "./components/ui";
import { errorMessage, usePortal } from "./lib/portal";
import type { Role } from "./lib/types";
import { LoginPage, homeFor } from "./pages/LoginPage";
const DocumentsPage = lazy(() =>
  import("./pages/DocumentsPage").then((module) => ({
    default: module.DocumentsPage,
  })),
);
const DocumentPage = lazy(() =>
  import("./pages/DocumentPage").then((module) => ({
    default: module.DocumentPage,
  })),
);
const JournalPage = lazy(() =>
  import("./pages/JournalPage").then((module) => ({
    default: module.JournalPage,
  })),
);
const AssignPage = lazy(() =>
  import("./pages/AssignPage").then((module) => ({
    default: module.AssignPage,
  })),
);
const PeoplePage = lazy(() =>
  import("./pages/PeoplePage").then((module) => ({
    default: module.PeoplePage,
  })),
);

const navigation: Record<
  Role,
  { path: string; label: string; icon: string }[]
> = {
  employee: [
    { path: "/documents", label: "Мои документы", icon: "▤" },
    { path: "/history", label: "История", icon: "↺" },
  ],
  specialist: [
    { path: "/journal", label: "Журнал ознакомлений", icon: "▤" },
    { path: "/assign", label: "Новое назначение", icon: "+" },
  ],
  admin: [
    { path: "/documents", label: "Документы на подпись", icon: "▤" },
    { path: "/history", label: "История подписания", icon: "↺" },
    { path: "/people", label: "Сотрудники", icon: "▤" },
  ],
};
function Allowed({
  role,
  children,
}: {
  role: Role | Role[];
  children: ReactNode;
}) {
  const { session } = usePortal();
  return session &&
    (Array.isArray(role)
      ? role.includes(session.role)
      : session.role === role) ? (
    children
  ) : (
    <Navigate to={homeFor(session?.role ?? "")} replace />
  );
}
function Layout() {
  const { data, session, logout } = usePortal();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const main = useRef<HTMLElement>(null);
  useEffect(() => {
    window.scrollTo({ top: 0 });
    main.current?.focus({ preventScroll: true });
  }, [location.pathname]);
  if (!session) return <Navigate to="/login" replace />;
  const person = data?.people.find((p) => p.id === session.person);
  async function exit() {
    setBusy(true);
    try {
      await logout();
      navigate("/login", { replace: true });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="app-shell">
      <a className="skip-link" href="#main">
        К содержанию
      </a>
      <header className="top">
        <div className="top-inner">
          <Brand />
          <div className="top-user">
            <span className="identity">
              {person?.name ??
                (session.role === "admin" ? "Администратор" : "Специалист")}
            </span>
            <button
              className="secondary exit"
              onClick={() => void exit()}
              disabled={busy}
            >
              Выйти
            </button>
          </div>
        </div>
      </header>
      <div className="workspace">
        <aside className="sidebar">
          <p className="sidebar-label">Кабинет</p>
          <nav aria-label="Разделы кабинета">
            {navigation[session.role].map((item) => (
              <NavLink
                key={item.path}
                to={item.path}
                className={({ isActive }) => (isActive ? "active" : "")}
              >
                <span className="nav-icon" aria-hidden="true">
                  {item.icon}
                </span>
                {item.label}
              </NavLink>
            ))}
          </nav>
          <p className="sidebar-note">
            Охрана труда
            <br />и пожарная безопасность
          </p>
        </aside>
        <main className="content" id="main" ref={main} tabIndex={-1}>
          {error && <Notice error>{error}</Notice>}
          <Suspense
            fallback={
              <p className="muted" role="status">
                Загрузка…
              </p>
            }
          >
            <Outlet />
          </Suspense>
        </main>
      </div>
    </div>
  );
}
export function App() {
  const { loading, error, session, refresh } = usePortal();
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState("");
  if (loading)
    return (
      <main className="loading" aria-busy="true">
        <Brand />
      </main>
    );
  if (error && !session) return <LoginPage serviceError={error} />;
  if (error)
    return (
      <main className="loading">
        <div className="panel fields">
          <Brand />
          <Notice error>{retryError || error}</Notice>
          <button
            className="primary"
            disabled={retrying}
            onClick={async () => {
              setRetrying(true);
              try {
                await refresh();
              } catch (e) {
                setRetryError(errorMessage(e));
              } finally {
                setRetrying(false);
              }
            }}
          >
            {retrying ? "Загрузка…" : "Повторить"}
          </button>
        </div>
      </main>
    );
  return (
    <Routes>
      <Route
        path="/login"
        element={
          session ? (
            <Navigate to={homeFor(session.role)} replace />
          ) : (
            <LoginPage />
          )
        }
      />
      <Route element={<Layout />}>
        <Route
          index
          element={
            <Navigate to={session ? homeFor(session.role) : "/login"} replace />
          }
        />
        <Route
          path="/documents"
          element={
            <Allowed role={["employee", "admin"]}>
              <DocumentsPage />
            </Allowed>
          }
        />
        <Route
          path="/history"
          element={
            <Allowed role={["employee", "admin"]}>
              <DocumentsPage history />
            </Allowed>
          }
        />
        <Route
          path="/documents/:id"
          element={
            <Allowed role={["employee", "admin"]}>
              <DocumentPage />
            </Allowed>
          }
        />
        <Route
          path="/journal"
          element={
            <Allowed role="specialist">
              <JournalPage />
            </Allowed>
          }
        />
        <Route
          path="/assign"
          element={
            <Allowed role="specialist">
              <AssignPage />
            </Allowed>
          }
        />
        <Route
          path="/people"
          element={
            <Allowed role="admin">
              <PeoplePage />
            </Allowed>
          }
        />
        <Route
          path="*"
          element={
            <Navigate to={session ? homeFor(session.role) : "/login"} replace />
          }
        />
      </Route>
    </Routes>
  );
}
