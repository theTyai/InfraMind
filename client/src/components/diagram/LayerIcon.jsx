import { ArrowRightLeft, Cog, Database, FunctionSquare, MonitorSmartphone, Plug, ShieldCheck, Table2 } from "lucide-react";

const LAYER = { client: MonitorSmartphone, middleware: ShieldCheck, controller: ArrowRightLeft, service: FunctionSquare, job: Cog, repository: Database, integration: Plug, model: Table2 };

/** What a module is for, at a glance. Its colour follows the same rule as everywhere: logic blue, data teal. */
export function LayerIcon({ layer, size = 14, ...rest }) {
  const I = LAYER[layer] || FunctionSquare;
  return <I width={size} height={size} className={`layer-icon ${layer}`} aria-hidden {...rest} />;
}

export const LAYER_ONE = { client: "API client", middleware: "middleware", controller: "controller", service: "service", job: "job", repository: "repository", integration: "integration", model: "model" };
