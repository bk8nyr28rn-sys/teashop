/** A small flag next to an LGBTQ community's name. Render only when appearance is "flags". */
export function FlagMark({ slug, size }: { slug: string; size?: "sm" }) {
  return <span aria-hidden className="flag-mark" data-flag={slug} data-size={size} />;
}
