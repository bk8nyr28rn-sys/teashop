import Link from "next/link";

/**
 * Explicit, separate consent to process someone's LGBTQ community choice
 * (it reveals sexual orientation or gender identity — sensitive personal data).
 * Not pre-ticked; the server checks it whenever an LGBTQ community is involved.
 */
export function ConsentField(props: {
  locale: string;
  /** Text with a "{policy}" placeholder where the privacy policy link goes. */
  text: string;
  policyLabel: string;
  defaultChecked?: boolean;
  required?: boolean;
}) {
  const [before, after = ""] = props.text.split("{policy}");
  return (
    <label
      className="flex items-start gap-2 rounded-xl border border-line bg-surface-2 p-3 text-sm"
      data-testid="consent"
    >
      <input
        type="checkbox"
        name="sensitiveConsent"
        required={props.required}
        defaultChecked={props.defaultChecked}
        className="mt-1"
      />
      <span>
        {before}
        <Link href={`/${props.locale}/privacy`} target="_blank" rel="noopener" className="underline underline-offset-2">
          {props.policyLabel}
        </Link>
        {after}
      </span>
    </label>
  );
}
