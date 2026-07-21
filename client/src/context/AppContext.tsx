import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { CheckCircle2, AlertCircle, Info, X } from "lucide-react";
import { Auth, type User } from "../lib/api";

// ── Theme ───────────────────────────────────────────────────────────────────
type Theme = "dark" | "light";
const ThemeCtx = createContext<{ theme: Theme; setTheme: (t: Theme) => void; toggle: () => void }>(null!);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<Theme>(() => (document.documentElement.dataset.theme as Theme) || "dark");
  const setTheme = useCallback((t: Theme) => {
    setThemeState(t);
    document.documentElement.dataset.theme = t;
    try { localStorage.setItem("im-theme", t); } catch { /* private mode */ }
  }, []);
  const value = useMemo(() => ({ theme, setTheme, toggle: () => setTheme(theme === "dark" ? "light" : "dark") }), [theme, setTheme]);
  return <ThemeCtx.Provider value={value}>{children}</ThemeCtx.Provider>;
}
export const useTheme = () => useContext(ThemeCtx);

// ── Toasts ──────────────────────────────────────────────────────────────────
type ToastKind = "success" | "error" | "info";
interface ToastItem { id: number; kind: ToastKind; title: string; body?: string; }
const ToastCtx = createContext<{ toast: (kind: ToastKind, title: string, body?: string) => void }>(null!);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const seq = useRef(0);
  const dismiss = (id: number) => setItems(list => list.filter(t => t.id !== id));
  const toast = useCallback((kind: ToastKind, title: string, body?: string) => {
    const id = ++seq.current;
    setItems(list => [...list.slice(-3), { id, kind, title, body }]);
    setTimeout(() => dismiss(id), kind === "error" ? 7000 : 4000);
  }, []);
  const Icon = { success: CheckCircle2, error: AlertCircle, info: Info };
  return (
    <ToastCtx.Provider value={useMemo(() => ({ toast }), [toast])}>
      {children}
      <div className="toasts" role="region" aria-label="Notifications" aria-live="polite">
        {items.map(t => {
          const I = Icon[t.kind];
          return (
            <div key={t.id} className={`toast toast-${t.kind}`} role={t.kind === "error" ? "alert" : "status"}>
              <I />
              <div className="grow">
                <div className="toast-title">{t.title}</div>
                {t.body && <div className="toast-body">{t.body}</div>}
              </div>
              <button className="icon-btn icon-btn-sm" aria-label="Dismiss" onClick={() => dismiss(t.id)}><X /></button>
            </div>
          );
        })}
      </div>
    </ToastCtx.Provider>
  );
}
export const useToast = () => useContext(ToastCtx).toast;

// ── Auth ────────────────────────────────────────────────────────────────────
interface AuthState {
  user: User | null;
  loading: boolean;
  ai: { configured: boolean; model: string | null };
  signin: (email: string, password: string) => Promise<void>;
  signup: (email: string, password: string, displayName?: string) => Promise<void>;
  signout: () => Promise<void>;
  refresh: () => Promise<void>;
  setUser: (u: User) => void;
}
const AuthCtx = createContext<AuthState>(null!);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [ai, setAi] = useState({ configured: false, model: null as string | null });

  const refresh = useCallback(async () => {
    try {
      const r = await Auth.session();
      setUser(r.user);
      setAi(r.ai);
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { refresh(); }, [refresh]);

  const value = useMemo<AuthState>(() => ({
    user, loading, ai, setUser,
    refresh,
    signin: async (email, password) => { await Auth.signin(email, password); await refresh(); },
    signup: async (email, password, displayName) => { await Auth.signup({ email, password, displayName }); await refresh(); },
    signout: async () => { await Auth.signout().catch(() => {}); setUser(null); }
  }), [user, loading, ai, refresh]);
  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}
export const useAuth = () => useContext(AuthCtx);
