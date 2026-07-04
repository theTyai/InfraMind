import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, AlertTriangle, XCircle, CircleDashed, Loader2, Monitor, Server, Shield, Database, Zap, Layers, Cog, HardDrive, Globe, Split, Network, Waypoints } from "lucide-react";
import type { ComponentKind, CompilerSummary, Verification } from "@inframind/engine";
import { Badge } from "./ui";

export function Logo({ to = "/", compact }: { to?: string; compact?: boolean }) {
  return (
    <Link to={to} className="logo" aria-label="InfraMind home">
      <svg viewBox="0 0 32 32" width="22" height="22" aria-hidden>
        <rect width="32" height="32" rx="8" fill="var(--surface-2)" stroke="var(--border)" />
        <path d="M9 22V10m7 12V14m7 8v-6" stroke="var(--accent)" strokeWidth="3" strokeLinecap="round" />
        <circle cx="9" cy="10" r="2.5" fill="var(--violet)" /><circle cx="16" cy="14" r="2.5" fill="var(--violet)" /><circle cx="23" cy="16" r="2.5" fill="var(--violet)" />
      </svg>
      {!compact && <span>InfraMind</span>}
    </Link>
  );
}

export function CompilerBadge({ summary, compact }: { summary?: Partial<CompilerSummary> | null; compact?: boolean }) {
  const s = summary?.status || "not_evaluated";
  if (s === "verified") return <Badge tone="success"><CheckCircle2 />{compact ? "Verified" : `Verified · ${summary?.health ?? 0}%`}</Badge>;
  if (s === "warnings") return <Badge tone="warning"><AlertTriangle />{compact ? `${summary?.warnings} warn` : `${summary?.warnings} warning${summary?.warnings === 1 ? "" : "s"} · ${summary?.health}%`}</Badge>;
  if (s === "failed") return <Badge tone="error"><XCircle />{compact ? `${summary?.errors} err` : `${summary?.errors} error${summary?.errors === 1 ? "" : "s"} · ${summary?.health}%`}</Badge>;
  return <Badge><CircleDashed />Not evaluated</Badge>;
}

export function VerificationBadge({ v }: { v: Verification }) {
  if (v === "verified") return <Badge tone="success"><CheckCircle2 />Verified</Badge>;
  if (v === "unverified") return <Badge tone="error"><XCircle />Unverified</Badge>;
  return <Badge><CircleDashed />Not evaluated</Badge>;
}

export function ProjectStatusBadge({ status }: { status: string }) {
  if (status === "generating") return <Badge tone="accent"><Loader2 className="spin" />Generating</Badge>;
  if (status === "failed") return <Badge tone="error">Generation failed</Badge>;
  if (status === "draft") return <Badge>Draft</Badge>;
  return null;
}

export const KIND_ICON: Record<ComponentKind, typeof Server> = {
  frontend: Monitor, backend: Server, gateway: Split, auth: Shield, database: Database, cache: Zap,
  queue: Layers, worker: Cog, storage: HardDrive, external: Globe, loadbalancer: Network
};
export const KIND_LABEL: Record<ComponentKind, string> = {
  frontend: "Frontend", backend: "Backend", gateway: "Gateway", auth: "Auth service", database: "Database", cache: "Cache",
  queue: "Message queue", worker: "Worker", storage: "Storage", external: "External API", loadbalancer: "Load balancer"
};
export function KindIcon({ kind, size = 14 }: { kind: ComponentKind; size?: number }) {
  const I = KIND_ICON[kind] || Waypoints;
  return <I width={size} height={size} style={{ color: `var(--k-${kind})`, flex: "none" }} aria-hidden />;
}

export function Stat({ label, value, hint, icon }: { label: string; value: ReactNode; hint?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="stat card">
      <div className="stat-label">{icon}{label}</div>
      <div className="stat-value">{value}</div>
      {hint && <div className="stat-hint">{hint}</div>}
    </div>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="page-header">
      <div>
        <h1 className="page-title">{title}</h1>
        {subtitle && <p className="page-subtitle">{subtitle}</p>}
      </div>
      {actions && <div className="row">{actions}</div>}
    </div>
  );
}
