import { Link } from "react-router-dom";
import {
  CheckCircle2,
  AlertTriangle,
  XCircle,
  CircleDashed,
  Loader2,
  Monitor,
  Server,
  Shield,
  Database,
  Zap,
  Layers,
  Cog,
  HardDrive,
  Globe,
  Split,
  Network,
  Waypoints
} from "lucide-react";
import { Badge } from "./ui";

export function Logo({ to = "/", compact }) {
  return (
    <Link to={to} className="logo" aria-label="InfraMind home">
      <svg viewBox="0 0 32 32" width="28" height="28" aria-hidden>
        <rect width="32" height="32" rx="4" fill="var(--sheet)" />
        <path d="M11 11h6.5M20.5 14.5v3M17.5 21H11M8.5 14v4" stroke="var(--sheet-line)" strokeWidth="1.6" fill="none" />
        <rect x="6" y="8" width="5" height="6" fill="none" stroke="#fff" strokeWidth="1.6" />
        <rect x="17.5" y="8" width="6" height="6" fill="var(--pencil)" stroke="var(--pencil)" strokeWidth="1.6" />
        <rect x="6" y="18" width="5" height="6" fill="none" stroke="#fff" strokeWidth="1.6" />
        <rect x="17.5" y="18" width="6" height="6" fill="none" stroke="#fff" strokeWidth="1.6" />
      </svg>
      {!compact && <span>InfraMind</span>}
    </Link>
  );
}

/** Result of the automatic checks, in words. */
export function CompilerBadge({ summary }) {
  const s = summary?.status || "not_evaluated";
  const e = summary?.errors || 0,
    w = summary?.warnings || 0;
  if (s === "verified")
    return (
      <Badge tone="success">
        <CheckCircle2 />
        No problems found
      </Badge>
    );
  if (s === "warnings")
    return (
      <Badge tone="warning">
        <AlertTriangle />
        {w} to review
      </Badge>
    );
  if (s === "failed")
    return (
      <Badge tone="error">
        <XCircle />
        {e} to fix
      </Badge>
    );
  return (
    <Badge>
      <CircleDashed />
      Not checked
    </Badge>
  );
}

export function VerificationBadge({ v }) {
  if (v === "verified")
    return (
      <Badge tone="success">
        <CheckCircle2 />
        Passed
      </Badge>
    );
  if (v === "unverified")
    return (
      <Badge tone="error">
        <XCircle />
        Failed
      </Badge>
    );
  return (
    <Badge>
      <CircleDashed />
      Not checked
    </Badge>
  );
}

export function ProjectStatusBadge({ status }) {
  if (status === "generating")
    return (
      <Badge tone="accent">
        <Loader2 className="spin" />
        Generating
      </Badge>
    );
  if (status === "failed") return <Badge tone="error">Generation failed</Badge>;
  if (status === "draft") return <Badge>Draft</Badge>;
  return null;
}

export const KIND_ICON = {
  frontend: Monitor,
  backend: Server,
  gateway: Split,
  auth: Shield,
  database: Database,
  cache: Zap,
  queue: Layers,
  worker: Cog,
  storage: HardDrive,
  external: Globe,
  loadbalancer: Network
};
export const KIND_LABEL = {
  frontend: "Frontend",
  backend: "Backend",
  gateway: "Gateway",
  auth: "Auth service",
  database: "Database",
  cache: "Cache",
  queue: "Message queue",
  worker: "Worker",
  storage: "Storage",
  external: "External API",
  loadbalancer: "Load balancer"
};
export function KindIcon({ kind, size = 14 }) {
  const I = KIND_ICON[kind] || Waypoints;
  return <I width={size} height={size} style={{ color: `var(--k-${kind})`, flex: "none" }} aria-hidden />;
}

export function Stat({ label, value, hint, icon }) {
  return (
    <div className="stat card">
      <div className="stat-label">
        {icon}
        {label}
      </div>
      <div className="stat-value">{value}</div>
      {hint && <div className="stat-hint">{hint}</div>}
    </div>
  );
}

export function PageHeader({ title, subtitle, actions }) {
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
