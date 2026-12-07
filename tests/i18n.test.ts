import { describe, expect, it } from "vitest";
import en from "@/i18n/dictionaries/en.json";
import zh from "@/i18n/dictionaries/zh.json";

function shape(value: unknown, prefix = ""): string[] {
  if (Array.isArray(value)) return [`${prefix}[${value.length}]`];
  if (value && typeof value === "object") {
    return Object.entries(value).flatMap(([k, v]) => shape(v, prefix ? `${prefix}.${k}` : k));
  }
  return [prefix];
}

function placeholders(value: unknown, prefix = ""): string[] {
  if (typeof value === "string") return (value.match(/\{\w+\}/g) ?? []).map((p) => `${prefix}:${p}`).sort();
  if (value && typeof value === "object") {
    return Object.entries(value).flatMap(([k, v]) => placeholders(v, prefix ? `${prefix}.${k}` : k));
  }
  return [];
}

describe("dictionaries", () => {
  it("zh has exactly the same keys as en", () => {
    expect(shape(zh).sort()).toEqual(shape(en).sort());
  });

  it("zh keeps every {placeholder} used by en", () => {
    expect(placeholders(zh).sort()).toEqual(placeholders(en).sort());
  });
});

describe("safeNext", () => {
  it("keeps same-site paths in the same language and drops everything else", async () => {
    const { safeNext } = await import("@/lib/safe-next");
    expect(safeNext("zh", "/zh/communities/lesbian")).toBe("/zh/communities/lesbian");
    expect(safeNext("zh", "/zh/c/les-chat/mod")).toBe("/zh/c/les-chat/mod");
    expect(safeNext("zh", "/en/communities/lesbian")).toBeNull();
    expect(safeNext("zh", "//evil.example/zh/")).toBeNull();
    expect(safeNext("zh", "/zh//evil.example")).toBeNull();
    expect(safeNext("zh", "https://evil.example/zh/x")).toBeNull();
    expect(safeNext("zh", "/zh/\\evil")).toBeNull();
    expect(safeNext("zh", "/zh/<script>")).toBeNull();
    expect(safeNext("zh", undefined)).toBeNull();
  });
});

describe("appearance", () => {
  it("defaults to flags; only the five LGBTQ communities have one", async () => {
    const { hasFlag, parseAppearance } = await import("@/lib/appearance");
    expect(parseAppearance(undefined)).toBe("flags");
    expect(parseAppearance("neutral")).toBe("neutral");
    expect(parseAppearance("rainbow")).toBe("flags");
    expect(["lesbian", "gay", "bi", "trans", "queer"].every(hasFlag)).toBe(true);
    expect(hasFlag("books")).toBe(false);
    expect(hasFlag(null)).toBe(false);
  });
});

describe("pronouns", () => {
  it("accepts presets or short plain text, and nothing else", async () => {
    const { normalizePronouns, pronounLabel } = await import("@/lib/pronouns");
    expect(normalizePronouns("")).toBeNull();
    expect(normalizePronouns("  they ")).toBe("they");
    expect(normalizePronouns("xe/xem")).toBe("xe/xem");
    expect(normalizePronouns("她/TA")).toBe("她/TA");
    expect(normalizePronouns("x".repeat(21))).toBeUndefined();
    expect(normalizePronouns("<b>hi</b>")).toBeUndefined();
    expect(normalizePronouns("see https://x.y")).toBeUndefined();
    const labels = { she: "她", he: "他", they: "TA" };
    expect(pronounLabel("they", labels)).toBe("TA");
    expect(pronounLabel("xe/xem", labels)).toBe("xe/xem");
    expect(pronounLabel(null, labels)).toBeNull();
  });
});
