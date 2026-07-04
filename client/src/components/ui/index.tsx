import {
  forwardRef, useCallback, useEffect, useId, useLayoutEffect, useRef, useState,
  type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes
} from "react";
import { createPortal } from "react-dom";
import { Check, ChevronRight, Copy, Eye, EyeOff, Search, X } from "lucide-react";
import { Link } from "react-router-dom";
import { cx } from "../../lib/format";
import { copyText } from "../../lib/download";
import { highlight, type Lang } from "../../lib/highlight";

// ── Button ──────────────────────────────────────────────────────────────────
type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "default" | "primary" | "ghost" | "danger" | "success";
  size?: "sm" | "md" | "lg";
  loading?: boolean;
  icon?: ReactNode;
  block?: boolean;
};
export const Button = forwardRef<HTMLButtonElement, BtnProps>(function Button(
  { variant = "default", size = "md", loading, icon, block, className, children, disabled, type = "button", ...rest }, ref
) {
  return (
    <button ref={ref} type={type} className={cx("btn", variant !== "default" && `btn-${variant}`, size !== "md" && `btn-${size}`, block && "btn-block", className)} disabled={disabled || loading} aria-busy={loading || undefined} {...rest}>
      {loading ? <span className="spinner" aria-hidden /> : icon}
      {children}
    </button>
  );
});

type IconBtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { label: string; size?: "sm" | "md"; active?: boolean; shortcut?: string };
export const IconButton = forwardRef<HTMLButtonElement, IconBtnProps>(function IconButton({ label, size = "md", active, shortcut, className, children, ...rest }, ref) {
  return (
    <Tooltip content={label} shortcut={shortcut}>
      <button ref={ref} type="button" aria-label={label} aria-pressed={active === undefined ? undefined : active} className={cx("icon-btn", size === "sm" && "icon-btn-sm", className)} {...rest}>
        {children}
      </button>
    </Tooltip>
  );
});

// ── Tooltip ─────────────────────────────────────────────────────────────────
export function Tooltip({ content, shortcut, children, side = "bottom" }: { content: ReactNode; shortcut?: string; children: ReactNode; side?: "bottom" | "top" | "right" }) {
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const timer = useRef<number>();
  const wrap = useRef<HTMLSpanElement>(null);
  const show = () => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      const el = wrap.current?.firstElementChild as HTMLElement | null;
      if (!el) return;
      const r = el.getBoundingClientRect();
      setPos(side === "right" ? { x: r.right + 8, y: r.top + r.height / 2 - 12 } : side === "top" ? { x: r.left + r.width / 2, y: r.top - 30 } : { x: r.left + r.width / 2, y: r.bottom + 6 });
    }, 350);
  };
  const hide = () => { window.clearTimeout(timer.current); setPos(null); };
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return (
    <span ref={wrap} style={{ display: "contents" }} onMouseEnter={show} onMouseLeave={hide} onFocus={show} onBlur={hide} onMouseDown={hide}>
      {children}
      {pos && createPortal(
        <div className="tooltip" role="tooltip" style={side === "right" ? { left: pos.x, top: pos.y } : { left: pos.x, top: pos.y, transform: "translateX(-50%)" }}>
          {content}{shortcut && <span className="kbd">{shortcut}</span>}
        </div>, document.body)}
    </span>
  );
}

// ── Inputs ──────────────────────────────────────────────────────────────────
type FieldProps = { label?: ReactNode; hint?: ReactNode; error?: string; children: (id: string) => ReactNode; aside?: ReactNode };
export function Field({ label, hint, error, children, aside }: FieldProps) {
  const id = useId();
  return (
    <div className="field">
      {label && <label className="field-label" htmlFor={id}><span>{label}</span>{aside}</label>}
      {children(id)}
      {error ? <span className="field-error" role="alert">{error}</span> : hint ? <span className="field-hint">{hint}</span> : null}
    </div>
  );
}

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }>(function Input({ className, invalid, ...rest }, ref) {
  return <input ref={ref} className={cx("input", className)} aria-invalid={invalid || undefined} {...rest} />;
});

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement> & { invalid?: boolean }>(function Textarea({ className, invalid, ...rest }, ref) {
  return <textarea ref={ref} className={cx("textarea", className)} aria-invalid={invalid || undefined} {...rest} />;
});

export function PasswordInput(props: InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }) {
  const [show, setShow] = useState(false);
  return (
    <div className="input-wrap">
      <Input {...props} type={show ? "text" : "password"} style={{ paddingRight: 36 }} />
      <span className="input-suffix">
        <button type="button" className="icon-btn icon-btn-sm" aria-label={show ? "Hide password" : "Show password"} onClick={() => setShow(s => !s)}>{show ? <EyeOff /> : <Eye />}</button>
      </span>
    </div>
  );
}

export const SearchInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { onClear?: () => void }>(function SearchInput({ onClear, value, ...rest }, ref) {
  return (
    <div className="input-wrap">
      <Search />
      <Input ref={ref} type="search" value={value} {...rest} />
      {onClear && value ? <span className="input-suffix"><button type="button" className="icon-btn icon-btn-sm" aria-label="Clear search" onClick={onClear}><X /></button></span> : null}
    </div>
  );
});

// ── Badges ──────────────────────────────────────────────────────────────────
export function Badge({ tone, dot, square, children, title }: { tone?: "success" | "warning" | "error" | "info" | "accent" | "violet"; dot?: boolean; square?: boolean; children: ReactNode; title?: string }) {
  return <span title={title} className={cx("badge", tone && `badge-${tone}`, dot && "badge-dot", square && "badge-square")}>{children}</span>;
}

export function MethodBadge({ method }: { method: string }) {
  return <span className={`method method-${method}`}>{method}</span>;
}

export function Kbd({ children }: { children: ReactNode }) { return <span className="kbd">{children}</span>; }

export function IdChip({ id, onClick }: { id: string; onClick?: () => void }) {
  return onClick ? <button type="button" className="id-chip" onClick={onClick} title={`Go to ${id}`}>{id}</button> : <span className="id-chip">{id}</span>;
}

// ── Tabs & segmented control ────────────────────────────────────────────────
export function Tabs<T extends string>({ tabs, value, onChange, className }: { tabs: { id: T; label: ReactNode; icon?: ReactNode; count?: number }[]; value: T; onChange: (v: T) => void; className?: string }) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const onKey = (e: React.KeyboardEvent, i: number) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    const next = (i + (e.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
    refs.current[next]?.focus();
    onChange(tabs[next].id);
  };
  return (
    <div className={cx("tabs", className)} role="tablist">
      {tabs.map((t, i) => (
        <button key={t.id} ref={el => (refs.current[i] = el)} role="tab" type="button" className="tab" aria-selected={value === t.id} tabIndex={value === t.id ? 0 : -1} onClick={() => onChange(t.id)} onKeyDown={e => onKey(e, i)}>
          {t.icon}{t.label}{t.count !== undefined && <span className="count">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function Segmented<T extends string>({ options, value, onChange, label }: { options: { id: T; label: ReactNode; icon?: ReactNode; title?: string }[]; value: T; onChange: (v: T) => void; label: string }) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map(o => (
        <button key={o.id} type="button" aria-pressed={value === o.id} title={o.title} onClick={() => onChange(o.id)}>{o.icon}{o.label}</button>
      ))}
    </div>
  );
}

// ── Dialog / Drawer ─────────────────────────────────────────────────────────
function useEscape(onClose: () => void, active = true) {
  useEffect(() => {
    if (!active) return;
    const h = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } };
    window.addEventListener("keydown", h, true);
    return () => window.removeEventListener("keydown", h, true);
  }, [onClose, active]);
}

function useFocusTrap(open: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const el = ref.current;
    const first = el?.querySelector<HTMLElement>("[autofocus], input, textarea, button:not([disabled]), [href]");
    first?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Tab" || !el) return;
      const nodes = [...el.querySelectorAll<HTMLElement>("input, textarea, select, button:not([disabled]), [href], [tabindex]:not([tabindex='-1'])")];
      if (!nodes.length) return;
      const [a, b] = [nodes[0], nodes[nodes.length - 1]];
      if (e.shiftKey && document.activeElement === a) { e.preventDefault(); b.focus(); }
      else if (!e.shiftKey && document.activeElement === b) { e.preventDefault(); a.focus(); }
    };
    el?.addEventListener("keydown", onKey);
    return () => { el?.removeEventListener("keydown", onKey); prev?.focus?.(); };
  }, [open]);
  return ref;
}

export function Dialog({ open, onClose, title, children, footer, width }: { open: boolean; onClose: () => void; title: ReactNode; children?: ReactNode; footer?: ReactNode; width?: number }) {
  useEscape(onClose, open);
  const ref = useFocusTrap(open);
  if (!open) return null;
  return createPortal(
    <>
      <div className="overlay" onClick={onClose} />
      <div ref={ref} className="dialog" role="dialog" aria-modal="true" aria-label={typeof title === "string" ? title : undefined} style={width ? { width: `min(${width}px, calc(100vw - 32px))` } : undefined}>
        <div className="dialog-header row-between">
          <div className="dialog-title">{title}</div>
          <button className="icon-btn" aria-label="Close" onClick={onClose}><X /></button>
        </div>
        {children && <div className="dialog-body">{children}</div>}
        {footer && <div className="dialog-footer">{footer}</div>}
      </div>
    </>, document.body);
}

export function ConfirmDialog({ open, onClose, onConfirm, title, body, confirmLabel = "Confirm", danger, loading }: { open: boolean; onClose: () => void; onConfirm: () => void; title: string; body: ReactNode; confirmLabel?: string; danger?: boolean; loading?: boolean }) {
  return (
    <Dialog open={open} onClose={onClose} title={title} footer={<>
      <Button variant="ghost" onClick={onClose}>Cancel</Button>
      <Button variant={danger ? "danger" : "primary"} onClick={onConfirm} loading={loading}>{confirmLabel}</Button>
    </>}>{body}</Dialog>
  );
}

export function Drawer({ open, onClose, title, children, footer }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; footer?: ReactNode }) {
  useEscape(onClose, open);
  const ref = useFocusTrap(open);
  if (!open) return null;
  return createPortal(
    <>
      <div className="overlay" onClick={onClose} />
      <div ref={ref} className="drawer" role="dialog" aria-modal="true">
        <div className="card-header"><div className="card-title">{title}</div><button className="icon-btn" aria-label="Close" onClick={onClose}><X /></button></div>
        <div style={{ flex: 1, overflow: "auto", padding: 16 }}>{children}</div>
        {footer && <div className="dialog-footer" style={{ borderTop: "1px solid var(--border-subtle)" }}>{footer}</div>}
      </div>
    </>, document.body);
}

// ── Menus (dropdown + context menu) ─────────────────────────────────────────
export interface MenuEntry { label?: string; icon?: ReactNode; onSelect?: () => void; danger?: boolean; shortcut?: string; separator?: boolean; heading?: string; disabled?: boolean; }

export function MenuPopover({ at, items, onClose }: { at: { x: number; y: number }; items: MenuEntry[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState(at);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setPos({ x: Math.min(at.x, window.innerWidth - r.width - 8), y: Math.min(at.y, window.innerHeight - r.height - 8) });
    el.querySelector<HTMLElement>(".menu-item")?.focus();
  }, [at]);
  useEscape(onClose);
  useEffect(() => {
    const h = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) onClose(); };
    const t = setTimeout(() => window.addEventListener("mousedown", h), 0);
    return () => { clearTimeout(t); window.removeEventListener("mousedown", h); };
  }, [onClose]);
  const onKey = (e: React.KeyboardEvent) => {
    const nodes = [...(ref.current?.querySelectorAll<HTMLElement>(".menu-item:not(:disabled)") || [])];
    const i = nodes.indexOf(document.activeElement as HTMLElement);
    if (e.key === "ArrowDown") { e.preventDefault(); nodes[(i + 1) % nodes.length]?.focus(); }
    if (e.key === "ArrowUp") { e.preventDefault(); nodes[(i - 1 + nodes.length) % nodes.length]?.focus(); }
  };
  return createPortal(
    <div ref={ref} className="menu" role="menu" style={{ left: pos.x, top: pos.y }} onKeyDown={onKey}>
      {items.map((it, i) => it.separator ? <div key={i} className="menu-sep" /> : it.heading ? <div key={i} className="menu-label">{it.heading}</div> : (
        <button key={i} role="menuitem" type="button" disabled={it.disabled} className={cx("menu-item", it.danger && "danger")} onClick={() => { onClose(); it.onSelect?.(); }}>
          {it.icon}{it.label}{it.shortcut && <span className="kbd">{it.shortcut}</span>}
        </button>
      ))}
    </div>, document.body);
}

export function Dropdown({ trigger, items, align = "start" }: { trigger: (props: { onClick: (e: React.MouseEvent) => void; "aria-haspopup": "menu"; "aria-expanded": boolean }) => ReactNode; items: MenuEntry[]; align?: "start" | "end" }) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const onClick = (e: React.MouseEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    setAt(a => (a ? null : { x: align === "end" ? r.right - 200 : r.left, y: r.bottom + 4 }));
  };
  return <>{trigger({ onClick, "aria-haspopup": "menu", "aria-expanded": !!at })}{at && <MenuPopover at={at} items={items} onClose={() => setAt(null)} />}</>;
}

export function useContextMenu() {
  const [menu, setMenu] = useState<{ at: { x: number; y: number }; items: MenuEntry[] } | null>(null);
  const open = useCallback((e: React.MouseEvent, items: MenuEntry[]) => { e.preventDefault(); setMenu({ at: { x: e.clientX, y: e.clientY }, items }); }, []);
  const node = menu ? <MenuPopover at={menu.at} items={menu.items} onClose={() => setMenu(null)} /> : null;
  return { open, node };
}

// ── Empty / skeleton / spinner ──────────────────────────────────────────────
export function EmptyState({ icon, title, body, action }: { icon?: ReactNode; title: string; body?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      {icon && <div className="empty-icon">{icon}</div>}
      <div className="empty-title">{title}</div>
      {body && <div className="empty-body">{body}</div>}
      {action}
    </div>
  );
}
export function Skeleton({ h = 14, w = "100%", style }: { h?: number; w?: number | string; style?: React.CSSProperties }) {
  return <div className="skeleton" style={{ height: h, width: w, ...style }} aria-hidden />;
}
export function Spinner({ label = "Loading" }: { label?: string }) { return <span className="spinner" role="status" aria-label={label} />; }

// ── Code block ──────────────────────────────────────────────────────────────
export function CodeBlock({ code, lang = "text", title, maxHeight, lineNumbers, actions }: { code: string; lang?: Lang; title?: ReactNode; maxHeight?: number; lineNumbers?: boolean; actions?: ReactNode }) {
  return (
    <div className="code" style={maxHeight ? ({ "--code-max": `${maxHeight}px` } as React.CSSProperties) : undefined}>
      <div className="code-header">
        <span className="truncate">{title || lang}</span>
        <span className="row" style={{ gap: 2 }}>{actions}<CopyButton text={code} /></span>
      </div>
      <pre><code>{highlight(code, lang, lineNumbers)}</code></pre>
    </div>
  );
}

export function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <IconButton label={done ? "Copied" : label} size="sm" onClick={async () => { if (await copyText(text)) { setDone(true); setTimeout(() => setDone(false), 1400); } }}>
      {done ? <Check /> : <Copy />}
    </IconButton>
  );
}

// ── Breadcrumbs ─────────────────────────────────────────────────────────────
export function Breadcrumbs({ items }: { items: { label: ReactNode; to?: string }[] }) {
  return (
    <nav className="crumbs" aria-label="Breadcrumb">
      {items.map((it, i) => (
        <span key={i} className="row" style={{ gap: 6, minWidth: 0 }}>
          {i > 0 && <ChevronRight />}
          {it.to ? <Link to={it.to} className="truncate">{it.label}</Link> : <span className="truncate" aria-current="page">{it.label}</span>}
        </span>
      ))}
    </nav>
  );
}

// ── Meters ──────────────────────────────────────────────────────────────────
export function Meter({ value, tone }: { value: number; tone?: "success" | "warning" | "error" }) {
  const color = tone ? `var(--${tone})` : undefined;
  return <div className="meter" role="meter" aria-valuenow={value} aria-valuemin={0} aria-valuemax={100}><span style={{ width: `${Math.max(0, Math.min(100, value))}%`, background: color }} /></div>;
}

export function HealthRing({ value, size = 44, status }: { value: number; size?: number; status?: string }) {
  const color = status === "failed" ? "var(--error)" : status === "warnings" ? "var(--warning)" : status === "verified" ? "var(--success)" : "var(--text-3)";
  return <div className="ring" style={{ "--val": value, "--size": `${size}px`, "--ring-color": color } as React.CSSProperties} aria-label={`Health ${value}%`}><span>{value}</span></div>;
}
