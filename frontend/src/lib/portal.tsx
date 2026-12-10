import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import type { ReactNode } from "react";
import { httpApi } from "./http-api";
import type { PortalApi, Session, Snapshot } from "./types";

export function errorMessage(error: unknown) {
  return error instanceof Error && error.name !== "ZodError"
    ? error.message
    : "Не удалось прочитать данные. Обновите страницу или обратитесь к администратору.";
}
type PortalContext = {
  data: Snapshot | null;
  session: Session | null;
  loading: boolean;
  error: string;
  refresh(): Promise<void>;
  login(login: string, password: string): Promise<Session>;
  logout(): Promise<void>;
  mutate<T>(action: (api: PortalApi) => Promise<T>): Promise<T>;
};
const Context = createContext<PortalContext | null>(null);
export function PortalProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<Snapshot | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const refresh = useCallback(async () => {
    const current = await httpApi.session();
    if (!current) {
      setSession(null);
      setData(null);
      setError("");
      return;
    }
    const snapshot = await httpApi.snapshot();
    setSession(current);
    setData(snapshot);
    setError("");
  }, []);
  useEffect(() => {
    let mounted = true;
    void refresh()
      .catch((e) => {
        if (mounted) setError(errorMessage(e));
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    const expired = () => {
      setSession(null);
      setData(null);
      setError("");
    };
    window.addEventListener("portal:unauthorized", expired);
    return () => {
      mounted = false;
      window.removeEventListener("portal:unauthorized", expired);
    };
  }, [refresh]);
  useEffect(() => {
    if (!session) return;
    let pending = false;
    const update = async () => {
      if (document.visibilityState === "hidden" || pending) return;
      pending = true;
      try {
        await refresh();
      } catch (e) {
        setError(errorMessage(e));
      } finally {
        pending = false;
      }
    };
    const timer = window.setInterval(() => void update(), 30000);
    window.addEventListener("focus", update);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", update);
    };
  }, [session?.role, session?.person, refresh]);
  const login = async (login: string, password: string) => {
    const next = await httpApi.login(login, password);
    const snapshot = await httpApi.snapshot();
    setSession(next);
    setData(snapshot);
    setError("");
    return next;
  };
  const logout = async () => {
    await httpApi.logout();
    setSession(null);
    setData(null);
  };
  async function mutate<T>(action: (api: PortalApi) => Promise<T>) {
    const result = await action(httpApi);
    try {
      await refresh();
    } catch {
      throw new Error(
        "Действие выполнено, но обновить данные не удалось. Обновите страницу перед повторной отправкой.",
      );
    }
    return result;
  }
  return (
    <Context.Provider
      value={{ data, session, loading, error, refresh, login, logout, mutate }}
    >
      {children}
    </Context.Provider>
  );
}
export function usePortal() {
  const value = useContext(Context);
  if (!value) throw new Error("PortalProvider is missing");
  return value;
}
