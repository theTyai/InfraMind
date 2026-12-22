import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, AlertCircle, Info, X } from "lucide-react";
import { Auth } from "../lib/api";
import { AnimatePresence, m, SPRING } from "../components/Motion";

const ThemeCtx = createContext(null);

export function ThemeProvider({ children }) {
  const [theme, setThemeState] = useState(() => document.documentElement.dataset.theme || "light");
  const setTheme = useCallback(t => {
    setThemeState(t);
    document.documentElement.dataset.theme = t;
    try {
      localStorage.setItem("im-theme", t);
    } catch {
      /* private mode */
    }
  }, []);
  const value = useMemo(() => ({ theme, setTheme, toggle: () => setTheme(theme === "dark" ? "light" : "dark") }), [theme, setTheme]);
  return <ThemeCtx.Provider value={value}>{children}</ThemeCtx.Provider>;
}
export const useTheme = () => useContext(ThemeCtx);

const ToastCtx = createContext(null);

export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);
  const seq = useRef(0);
  const dismiss = id => setItems(list => list.filter(t => t.id !== id));
  const toast = useCallback((kind, title, body) => {
    const id = ++seq.current;
    setItems(list => [...list.slice(-3), { id, kind, title, body }]);
    setTimeout(() => dismiss(id), kind === "error" ? 7000 : 4000);
  }, []);
  const Icon = { success: CheckCircle2, error: AlertCircle, info: Info };
  return (
    <ToastCtx.Provider value={useMemo(() => ({ toast }), [toast])}>
      {children}
      <div className="toasts" role="region" aria-label="Notifications" aria-live="polite">
        <AnimatePresence>
        {items.map(t => {
          const I = Icon[t.kind];
          return (
            <m.div
              key={t.id}
              layout="position"
              className={`toast toast-${t.kind}`}
              role={t.kind === "error" ? "alert" : "status"}
              initial={{ opacity: 0, x: 60 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 40, transition: { duration: 0.16 } }}
              transition={SPRING.plug}
            >
              <I />
              <div className="grow">
                <div className="toast-title">{t.title}</div>
                {t.body && <div className="toast-body">{t.body}</div>}
              </div>
              <button className="icon-btn icon-btn-sm" aria-label="Dismiss" onClick={() => dismiss(t.id)}>
                <X />
              </button>
            </m.div>
          );
        })}
        </AnimatePresence>
      </div>
    </ToastCtx.Provider>
  );
}
export const useToast = () => useContext(ToastCtx).toast;

const AuthCtx = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [ai, setAi] = useState({ configured: false, model: null });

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
  useEffect(() => {
    refresh();
  }, [refresh]);

  const value = useMemo(
    () => ({
      user,
      loading,
      ai,
      setUser,
      refresh,
      signin: async (email, password) => {
        await Auth.signin(email, password);
        await refresh();
      },
      signup: async (email, password, displayName) => {
        await Auth.signup({ email, password, displayName });
        await refresh();
      },
      signout: async () => {
        await Auth.signout().catch(() => {});
        setUser(null);
      }
    }),
    [user, loading, ai, refresh]
  );
  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}
export const useAuth = () => useContext(AuthCtx);
