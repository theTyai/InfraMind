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
  Waypoints,
  Pause,
  Play
} from "lucide-react";
import { Badge, IconButton } from "./ui";
import { setMotionPaused, useMotionPaused, useReducedMotion } from "../lib/motion";

export function Logo({ to = "/", compact }) {
  return (
    <Link to={to} className="logo" aria-label="Systemwright home">
      <svg viewBox="0 0 32 32" width="32" height="32" aria-hidden>
        <rect width="32" height="32" rx="6" fill="var(--surface-2)" />
        <path className="logo-wire" d="M8 9.5v5c0 6.5 16 1 16 8" fill="none" stroke="var(--signal)" strokeWidth="2.4" strokeLinecap="round" />
        <circle cx="8" cy="9" r="3.4" fill="var(--text)" />
        <circle cx="24" cy="23" r="3.4" fill="var(--text)" />
      </svg>
      {!compact && <span>Systemwright</span>}
    </Link>
  );
}

/** Stops and starts everything that moves by itself. Not shown when the system already asks for less movement. */
export function MotionButton({ className }) {
  const paused = useMotionPaused();
  const calm = useReducedMotion() && !paused;
  if (calm) return null;
  return (
    <IconButton className={className} label={paused ? "Play animations" : "Pause animations"} onClick={() => setMotionPaused(!paused)}>
      {paused ? <Play /> : <Pause />}
    </IconButton>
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
/** The icon of a part on a patch of its module's colour. */
export function KindIcon({ kind, size = 14 }) {
  const I = KIND_ICON[kind] || Waypoints;
  return (
    <span className="kind-icon" style={{ width: size + 7, height: size + 7 }} aria-hidden>
      <I width={size} height={size} />
    </span>
  );
}

export function PageHeader({ title, subtitle, actions }) {
  return (
    <div className="page-header">
      <div>
        <h1 className="page-title display">{title}</h1>
        {subtitle && <p className="page-subtitle">{subtitle}</p>}
      </div>
      {actions && <div className="row">{actions}</div>}
    </div>
  );
}
