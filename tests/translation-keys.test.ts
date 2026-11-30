import assert from "node:assert/strict";
import test from "node:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

// Every t("key") the code asks for must exist in both languages. A missing one throws
// at runtime and can blank a whole widget (the search box once showed nothing for this).
const messages = {
  en: JSON.parse(readFileSync("messages/en.json", "utf8")),
  bn: JSON.parse(readFileSync("messages/bn.json", "utf8")),
};

function has(tree: Record<string, unknown>, namespace: string, key: string) {
  let cursor: unknown = tree[namespace];
  for (const part of key.split(".")) {
    if (!cursor || typeof cursor !== "object" || !(part in cursor)) return false;
    cursor = (cursor as Record<string, unknown>)[part];
  }
  return true;
}

test("every translation key used in the code exists in en and bn", () => {
  const files = (readdirSync("src", { recursive: true }) as string[])
    .filter((file) => /\.tsx?$/.test(file) && !file.startsWith("generated"));
  const missing: string[] = [];
  for (const file of files) {
    const source = readFileSync(join("src", file), "utf8");
    const translators = source.matchAll(/const\s+(\w+)\s*=\s*(?:await\s+)?(?:useTranslations|getTranslations)\(\s*["'](\w+)["']\s*\)/g);
    for (const [, name, namespace] of translators) {
      const calls = source.matchAll(new RegExp(`\\b${name}(?:\\.rich|\\.raw)?\\(\\s*["']([\\w.]+)["']`, "g"));
      for (const [, key] of calls) {
        for (const [locale, tree] of Object.entries(messages)) {
          if (!has(tree, namespace, key)) missing.push(`${locale} ${namespace}.${key} (${file})`);
        }
      }
    }
  }
  assert.deepEqual([...new Set(missing)], []);
});
