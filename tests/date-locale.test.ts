import assert from "node:assert/strict";
import test from "node:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

// formatDate without a locale prints English ("Nov 26, 2026") on Bengali pages.
test("every formatDate call passes the page language", () => {
  const files = (readdirSync("src", { recursive: true }) as string[])
    .filter((file) => /\.tsx?$/.test(file) && !file.startsWith("generated") && !file.endsWith("lib/format.ts"));
  const missing: string[] = [];
  for (const file of files) {
    const source = readFileSync(join("src", file), "utf8");
    let from = 0;
    for (let start = source.indexOf("formatDate(", from); start >= 0; start = source.indexOf("formatDate(", from)) {
      let depth = 1;
      let index = start + "formatDate(".length;
      let comma = false;
      for (; depth > 0; index++) {
        const char = source[index];
        if ("([{".includes(char)) depth++;
        else if (")]}".includes(char)) depth--;
        else if (char === "," && depth === 1) comma = true;
      }
      if (!comma && !source.slice(start - 9, start).includes("function")) {
        missing.push(`${file}: ${source.slice(start, index)}`);
      }
      from = index;
    }
  }
  assert.deepEqual(missing, []);
});
