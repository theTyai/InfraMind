import { forwardRef, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronRight, Copy, Eye, EyeOff, Search, X } from "lucide-react";
import { Link } from "react-router-dom";
import { cx } from "../../lib/format";
import { copyText } from "../../lib/download";
import { highlight } from "../../lib/highlight";
import { Mark, Marks, Over } from "../Motion";

export const Button = forwardRef(function Button(
  { variant = "default", size = "md", loading, icon, block, className, children, disabled, type = "button", ...rest },
  ref
) {
  return (
    <button
      ref={ref}
      type={type}
      className={cx("btn", variant !== "default" && `btn-${variant}`, size !== "md" && `btn-${size}`, block && "btn-block", className)}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading ? <span className="spinner" aria-hidden /> : icon}
      {children}
    </button>
  );
});

export const IconButton = forwardRef(function IconButton({ label, size = "md", active, shortcut, className, children, ...rest }, ref) {
  return (
    <Tooltip content={label} shortcut={shortcut}>
      <button
        ref={ref}
        type="button"
        aria-label={label}
        aria-pressed={active === undefined ? undefined : active}
        className={cx("icon-btn", size === "sm" && "icon-btn-sm", className)}
        {...rest}
      >
        {children}
      </button>
    </Tooltip>
  );
});

// ── Tooltip ─────────────────────────────────────────────────────────────────
export function Tooltip({ content, shortcut, children, side = "bottom" }) {
  const [pos, setPos] = useState(null);
  const timer = useRef();
  const wrap = useRef(null);
  const show = () => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      const el = wrap.current?.firstElementChild;
      if (!el) return;
      const r = el.getBoundingClientRect();
      setPos(
        side === "right"
          ? { x: r.right + 8, y: r.top + r.height / 2 - 12 }
          : side === "top"
            ? { x: r.left + r.width / 2, y: r.top - 30 }
            : { x: r.left + r.width / 2, y: r.bottom + 6 }
      );
    }, 350);
  };
  const hide = () => {
    window.clearTimeout(timer.current);
    setPos(null);
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return (
    <span
      ref={wrap}
      style={{ display: "contents" }}
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={show}
      onBlur={hide}
      onMouseDown={hide}
    >
      {children}
      {pos &&
        createPortal(
          <div
            className="tooltip"
            role="tooltip"
            style={side === "right" ? { left: pos.x, top: pos.y } : { left: pos.x, top: pos.y, transform: "translateX(-50%)" }}
          >
            {content}
            {shortcut && <span className="kbd">{shortcut}</span>}
          </div>,
          document.body
        )}
    </span>
  );
}

export function Field({ label, hint, error, children, aside }) {
  const id = useId();
  return (
    <div className="field">
      {label && (
        <label className="field-label" htmlFor={id}>
          <span>{label}</span>
          {aside}
        </label>
      )}
      {children(id)}
      {error ? (
        <span className="field-error" role="alert">
          {error}
        </span>
      ) : hint ? (
        <span className="field-hint">{hint}</span>
      ) : null}
    </div>
  );
}

export const Input = forwardRef(function Input({ className, invalid, ...rest }, ref) {
  return <input ref={ref} className={cx("input", className)} aria-invalid={invalid || undefined} {...rest} />;
});

export const Textarea = forwardRef(function Textarea({ className, invalid, ...rest }, ref) {
  return <textarea ref={ref} className={cx("textarea", className)} aria-invalid={invalid || undefined} {...rest} />;
});

export function PasswordInput(props) {
  const [show, setShow] = useState(false);
  return (
    <div className="input-wrap">
      <Input {...props} type={show ? "text" : "password"} style={{ paddingRight: 36 }} />
      <span className="input-suffix">
        <button
          type="button"
          className="icon-btn icon-btn-sm"
          aria-label={show ? "Hide password" : "Show password"}
          onClick={() => setShow(s => !s)}
        >
          {show ? <EyeOff /> : <Eye />}
        </button>
      </span>
    </div>
  );
}

export const SearchInput = forwardRef(function SearchInput({ onClear, value, ...rest }, ref) {
  return (
    <div className="input-wrap">
      <Search />
      <Input ref={ref} type="search" value={value} {...rest} />
      {onClear && value ? (
        <span className="input-suffix">
          <button type="button" className="icon-btn icon-btn-sm" aria-label="Clear search" onClick={onClear}>
            <X />
          </button>
        </span>
      ) : null}
    </div>
  );
});

// ── Badges ──────────────────────────────────────────────────────────────────
export function Badge({ tone, dot, square, children, title }) {
  return (
    <span title={title} className={cx("badge", tone && `badge-${tone}`, dot && "badge-dot", square && "badge-square")}>
      {children}
    </span>
  );
}

export function MethodBadge({ method }) {
  return <span className={`method method-${method}`}>{method}</span>;
}

export function Kbd({ children }) {
  return <span className="kbd">{children}</span>;
}

export function IdChip({ id, onClick }) {
  return onClick ? (
    <button type="button" className="id-chip" onClick={onClick} title={`Go to ${id}`}>
      {id}
    </button>
  ) : (
    <span className="id-chip">{id}</span>
  );
}

// ── Tabs & segmented control ────────────────────────────────────────────────
export function Tabs({ tabs, value, onChange, className, label }) {
  const refs = useRef([]);
  const onKey = (e, i) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    const next = (i + (e.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
    refs.current[next]?.focus();
    onChange(tabs[next].id);
  };
  return (
    <Marks>
    <div className={cx("tabs", className)} role="tablist" aria-label={label}>
      {tabs.map((t, i) => (
        <button
          key={t.id}
          ref={el => (refs.current[i] = el)}
          role="tab"
          type="button"
          className="tab"
          aria-selected={value === t.id}
          tabIndex={value === t.id ? 0 : -1}
          onClick={() => onChange(t.id)}
          onKeyDown={e => onKey(e, i)}
        >
          {t.icon}
          {t.label}
          {t.count !== undefined && <span className="count">{t.count}</span>}
          {value === t.id && <Mark className="tab-mark" />}
        </button>
      ))}
    </div>
    </Marks>
  );
}

export function Segmented({ options, value, onChange, label }) {
  return (
    <Marks>
      <div className="segmented" role="group" aria-label={label}>
        {options.map(o => (
          <button key={o.id} type="button" aria-pressed={value === o.id} title={o.title} onClick={() => onChange(o.id)}>
            {value === o.id && <Mark className="seg-mark" />}
            {o.icon}
            {o.label && <span>{o.label}</span>}
          </button>
        ))}
      </div>
    </Marks>
  );
}

// ── Dialog / Drawer ─────────────────────────────────────────────────────────
function useEscape(onClose, active = true) {
  useEffect(() => {
    if (!active) return;
    const h = e => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", h, true);
    return () => window.removeEventListener("keydown", h, true);
  }, [onClose, active]);
}

function useFocusTrap(open) {
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement;
    const el = ref.current;
    const first = el?.querySelector("[autofocus], input, textarea, button:not([disabled]), [href]");
    first?.focus();
    const onKey = e => {
      if (e.key !== "Tab" || !el) return;
      const nodes = [...el.querySelectorAll("input, textarea, select, button:not([disabled]), [href], [tabindex]:not([tabindex='-1'])")];
      if (!nodes.length) return;
      const [a, b] = [nodes[0], nodes[nodes.length - 1]];
      if (e.shiftKey && document.activeElement === a) {
        e.preventDefault();
        b.focus();
      } else if (!e.shiftKey && document.activeElement === b) {
        e.preventDefault();
        a.focus();
      }
    };
    el?.addEventListener("keydown", onKey);
    return () => {
      el?.removeEventListener("keydown", onKey);
      prev?.focus?.();
    };
  }, [open]);
  return ref;
}

export function Dialog({ open, onClose, title, children, footer, width }) {
  useEscape(onClose, open);
  const ref = useFocusTrap(open);
  return createPortal(
    <Over open={open} onClose={onClose} place="dialog-place">
      <div
        ref={ref}
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-label={typeof title === "string" ? title : undefined}
        style={width ? { width: `min(${width}px, 100%)` } : undefined}
      >
        <div className="dialog-header row-between">
          <h2 className="dialog-title">{title}</h2>
          <button className="icon-btn" aria-label="Close" onClick={onClose}>
            <X />
          </button>
        </div>
        {children && <div className="dialog-body">{children}</div>}
        {footer && <div className="dialog-footer">{footer}</div>}
      </div>
    </Over>,
    document.body
  );
}

export function ConfirmDialog({ open, onClose, onConfirm, title, body, confirmLabel = "Confirm", danger, loading }) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant={danger ? "danger" : "primary"} onClick={onConfirm} loading={loading}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      {body}
    </Dialog>
  );
}

// ── Menus (dropdown + context menu) ─────────────────────────────────────────

export function MenuPopover({ at, items, onClose }) {
  const ref = useRef(null);
  const [pos, setPos] = useState(at);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setPos({ x: Math.min(at.x, window.innerWidth - r.width - 8), y: Math.min(at.y, window.innerHeight - r.height - 8) });
    el.querySelector(".menu-item")?.focus();
  }, [at]);
  useEscape(onClose);
  useEffect(() => {
    const h = e => {
      if (!ref.current?.contains(e.target)) onClose();
    };
    const t = setTimeout(() => window.addEventListener("mousedown", h), 0);
    return () => {
      clearTimeout(t);
      window.removeEventListener("mousedown", h);
    };
  }, [onClose]);
  const onKey = e => {
    const nodes = [...(ref.current?.querySelectorAll(".menu-item:not(:disabled)") || [])];
    const i = nodes.indexOf(document.activeElement);
    if (e.key === "ArrowDown") {
      e.preventDefault();
      nodes[(i + 1) % nodes.length]?.focus();
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      nodes[(i - 1 + nodes.length) % nodes.length]?.focus();
    }
  };
  return createPortal(
    <div ref={ref} className="menu" role="menu" style={{ left: pos.x, top: pos.y }} onKeyDown={onKey}>
      {items.map((it, i) =>
        it.separator ? (
          <div key={i} className="menu-sep" />
        ) : it.heading ? (
          <div key={i} className="menu-label">
            {it.heading}
          </div>
        ) : (
          <button
            key={i}
            role="menuitem"
            type="button"
            disabled={it.disabled}
            className={cx("menu-item", it.danger && "danger")}
            onClick={() => {
              onClose();
              it.onSelect?.();
            }}
          >
            {it.icon}
            {it.label}
            {it.shortcut && <span className="kbd">{it.shortcut}</span>}
          </button>
        )
      )}
    </div>,
    document.body
  );
}

export function Dropdown({ trigger, items, align = "start" }) {
  const [at, setAt] = useState(null);
  const onClick = e => {
    const r = e.currentTarget.getBoundingClientRect();
    setAt(a => (a ? null : { x: align === "end" ? r.right - 200 : r.left, y: r.bottom + 4 }));
  };
  return (
    <>
      {trigger({ onClick, "aria-haspopup": "menu", "aria-expanded": !!at })}
      {at && <MenuPopover at={at} items={items} onClose={() => setAt(null)} />}
    </>
  );
}

export function useContextMenu() {
  const [menu, setMenu] = useState(null);
  const open = useCallback((e, items) => {
    e.preventDefault();
    setMenu({ at: { x: e.clientX, y: e.clientY }, items });
  }, []);
  const node = menu ? <MenuPopover at={menu.at} items={menu.items} onClose={() => setMenu(null)} /> : null;
  return { open, node };
}

// ── Empty / skeleton / spinner ──────────────────────────────────────────────
export function EmptyState({ icon, title, body, action }) {
  return (
    <div className="empty">
      {icon && (
        <div className="empty-socket" aria-hidden>
          <svg className="wire" viewBox="0 0 132 74">
            <path d="M14 12C14 46 26 58 40 60" />
            <circle className="plug-ring" cx="42" cy="60" r="7" />
          </svg>
          <div className="empty-icon">{icon}</div>
        </div>
      )}
      <div className="empty-title">{title}</div>
      {body && <div className="empty-body">{body}</div>}
      {action}
    </div>
  );
}
export function Skeleton({ h = 14, w = "100%", style }) {
  return <div className="skeleton" style={{ height: h, width: w, ...style }} aria-hidden />;
}
export function Spinner({ label = "Loading" }) {
  return <span className="spinner" role="status" aria-label={label} />;
}

// ── Code block ──────────────────────────────────────────────────────────────
export function CodeBlock({ code, lang = "text", title, maxHeight, lineNumbers, actions }) {
  return (
    <div className="code" style={maxHeight ? { "--code-max": `${maxHeight}px` } : undefined}>
      <div className="code-header">
        <span className="truncate">{title || lang}</span>
        <span className="row" style={{ gap: 2 }}>
          {actions}
          <CopyButton text={code} />
        </span>
      </div>
      <pre>
        <code>{highlight(code, lang, lineNumbers)}</code>
      </pre>
    </div>
  );
}

export function CopyButton({ text, label = "Copy" }) {
  const [done, setDone] = useState(false);
  return (
    <IconButton
      label={done ? "Copied" : label}
      size="sm"
      onClick={async () => {
        if (await copyText(text)) {
          setDone(true);
          setTimeout(() => setDone(false), 1400);
        }
      }}
    >
      {done ? <Check /> : <Copy />}
    </IconButton>
  );
}

// ── Breadcrumbs ─────────────────────────────────────────────────────────────
export function Breadcrumbs({ items }) {
  return (
    <nav className="crumbs" aria-label="Breadcrumb">
      {items.map((it, i) => (
        <span key={i} className="row" style={{ gap: 6, minWidth: 0 }}>
          {i > 0 && <ChevronRight />}
          {it.to ? (
            <Link to={it.to} className="truncate">
              {it.label}
            </Link>
          ) : (
            <span className="truncate" aria-current="page">
              {it.label}
            </span>
          )}
        </span>
      ))}
    </nav>
  );
}

// ── Meters ──────────────────────────────────────────────────────────────────
export function Meter({ value, tone, label }) {
  return (
    <div className="meter" role="meter" aria-label={label} aria-valuenow={value} aria-valuemin={0} aria-valuemax={100}>
      <span style={{ width: `${Math.max(0, Math.min(100, value))}%`, "--tone": tone && `var(--${tone})` }} />
    </div>
  );
}

const point = (deg, r) => [80 + r * Math.sin((deg * Math.PI) / 180), 82 - r * Math.cos((deg * Math.PI) / 180)].map(n => n.toFixed(1)).join(" ");
const arc = (from, to, r) => `M${point(from, r)} A${r} ${r} 0 0 1 ${point(to, r)}`;
const SWEEP = 62; // degrees either side of straight up
const ZONES = [
  [-SWEEP, 13, "--alarm"],
  [13, 45, "--amber"],
  [45, SWEEP + 4, "--good"] // the 4 is the gap left after each zone
];

/** The share of checks that pass, as a needle on a dial. */
export function Dial({ value, width = 190, label }) {
  const angle = -SWEEP + (Math.max(0, Math.min(100, value)) / 100) * SWEEP * 2;
  return (
    <div className="dial" style={{ width }} role="img" aria-label={label || `${value}% of checks pass`}>
      <svg viewBox="4 6 152 86">
        {ZONES.map(([from, to, tone]) => (
          <path key={tone} className={cx("arc", angle >= from && angle < to && "on")} d={arc(from, to - 4, 66)} style={{ "--tone": `var(${tone})` }} />
        ))}
        {Array.from({ length: 11 }, (_, i) => -SWEEP + (i * SWEEP * 2) / 10).map(a => (
          <path key={a} className="tick" d={`M${point(a, 57)}L${point(a, 51)}`} />
        ))}
        <g className="needle" style={{ transform: `rotate(${angle}deg)`, transformOrigin: "80px 82px" }}>
          <path d="M80 82V24" />
        </g>
        <circle className="hub" cx="80" cy="82" r="4.5" />
      </svg>
    </div>
  );
}
