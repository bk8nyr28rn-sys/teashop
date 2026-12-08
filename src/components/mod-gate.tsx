import Link from "next/link";
import type { Dictionary } from "@/i18n/dictionaries";
import { ui } from "./ui";

/** Shown to moderators instead of applications and reports until this session passes two-step verification. */
export function ModGate(props: {
  lock: "setup" | "verify";
  locale: string;
  /** The page to come back to afterwards. */
  next: string;
  t: Dictionary["common"]["modGate"];
}) {
  const { t } = props;
  return (
    <section className={`${ui.notice} space-y-3`} data-testid="mod-gate">
      <h2 className={ui.h2}>🔐 {t.title}</h2>
      <p className="text-sm">{props.lock === "setup" ? t.setup : t.verify}</p>
      <Link
        href={`/${props.locale}/settings/security?next=${encodeURIComponent(props.next)}`}
        className={`${ui.button} inline-flex`}
      >
        {props.lock === "setup" ? t.setupCta : t.verifyCta}
      </Link>
    </section>
  );
}
