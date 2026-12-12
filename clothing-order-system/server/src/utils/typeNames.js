/**
 * Short, readable garment names for printed labels.
 * Display only: stored names are unchanged. Keep in step with client/src/lib/format.ts.
 */
const SHORT_NAMES = [
  // Longest first: "Netela · Tilet Emb" contains "Netela · Tilet".
  ["Netela · Tilet Emb", "Emb. tilet netela"],
  ["Netela · Tilet", "Tilet netela"],
  ["Netela · Emb", "Emb. netela"],
  ["Dress · Emb", "Emb. dress"],
  ["Dress · Plain", "Plain dress"]
];

export function shortTypeNames(text = "") {
  return SHORT_NAMES.reduce((out, [long, short]) => out.split(long).join(short), String(text));
}
