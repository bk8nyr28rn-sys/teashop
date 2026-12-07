import { pronounLabel, type PronounPreset } from "@/lib/pronouns";

/** A member's pronouns next to their nickname (only ever rendered on member-only pages). */
export function Pronouns({
  value,
  labels,
}: {
  value: string | null | undefined;
  labels: Record<PronounPreset, string>;
}) {
  const label = pronounLabel(value, labels);
  if (!label) return null;
  return (
    <span
      className="rounded-full bg-surface-2 px-1.5 text-[11px] font-normal text-muted"
      dir="auto"
      data-testid="pronouns"
    >
      {label}
    </span>
  );
}
