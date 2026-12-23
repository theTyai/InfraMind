import { CheckCheck, CircleDashed, CircleHelp, KeyRound, PackageCheck, PencilLine, RefreshCw, XCircle } from "lucide-react";
import { FILE_STATES } from "@systemwright/engine";
import { cx } from "../../lib/format";

const ICON = { generated: CircleDashed, built: PackageCheck, tested: CheckCheck, failing: XCircle, decision: CircleHelp, config: KeyRound, edited: PencilLine, behind: RefreshCw, kept: PencilLine };
const YOURS = {
  edited: { label: "Changed by you", about: "Your version is used. A new version of the blueprint never overwrites it." },
  behind: { label: "Out of step", about: "The blueprint changed this file after you did. Both versions are kept until you put them together." },
  kept: { label: "Only yours", about: "The blueprint no longer leads to this file. Your version is kept." }
};
export const stateInfo = id => YOURS[id] || FILE_STATES[id];

/** One fact about a file, as an icon with a word. `mark` shows the icon alone. */
export function Standing({ of, mark }) {
  const Icon = ICON[of];
  const { label, about } = stateInfo(of);
  return (
    <span className={cx("standing-mark", of, mark && "mark")} title={mark ? `${label}. ${about}` : about}>
      <Icon aria-hidden />
      <span className={mark ? "sr-only" : undefined}>{label}</span>
    </span>
  );
}

/** Everything that holds for a file, the most important first. */
export function factsOf(file, standing) {
  const s = standing.get(file.path);
  return [file.state !== "generated" && file.state, s?.state, ...(s?.flags || [])].filter(Boolean);
}
