// "ড়", "ঢ়" and "য়" can be typed as one character or as a letter plus a dot (nukta). Both look
// the same but compare as different text, so a name saved one way is missed when searched the
// other way. NFC turns every one of them into the letter-plus-dot form.
const SINGLE: [string, string][] = [
  ["ড়", "ড়"],
  ["ঢ়", "ঢ়"],
  ["য়", "য়"],
];

// Every way the text can be stored, for a database "contains" search that cannot normalize.
export function banglaSpellings(text: string): string[] {
  const joined = text.normalize("NFC");
  const single = SINGLE.reduce((value, [pair, one]) => value.split(pair).join(one), joined);
  return [...new Set([text, joined, single])];
}
