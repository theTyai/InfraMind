import { AppWindow, BookText, Cog, Database, DoorOpen, FileCode2, FlaskConical, Gavel, Layers, Plug, Repeat, Route, ShieldCheck, Timer, Wrench } from "lucide-react";

const ICON = {
  page: AppWindow, ui: AppWindow, api: Plug, route: Route, validator: ShieldCheck, controller: DoorOpen, service: Layers, policy: Gavel, workflow: Repeat, repository: Database, model: Database,
  integration: Plug, job: Timer, middleware: ShieldCheck, platform: Cog, config: Cog, seed: Database, test: FlaskConical, doc: BookText, tool: Wrench
};
export function FileIcon({ kind, ...rest }) {
  const Icon = ICON[kind] || FileCode2;
  return <Icon className="file-icon" aria-hidden {...rest} />;
}
