import { Link, NavLink } from "react-router-dom";
import { lang, tr } from "../lib/i18n";

const SPOKEN = ["placeholder", "title", "aria-label", "alt", "label"];
const isText = (c: unknown) => typeof c === "string" || typeof c === "number";

/** Neighbouring words and numbers are one sentence: translate them together. */
function sentences(children: unknown[]) {
  const out = [...children];
  for (let i = 0; i < out.length; ) {
    if (!isText(out[i])) {
      i++;
      continue;
    }
    let j = i;
    while (j < out.length && isText(out[j])) j++;
    const text = out.slice(i, j).join("");
    const said = tr(text);
    if (said !== text) {
      // Keep every position, so React still matches the elements around it.
      out[i] = said;
      for (let k = i + 1; k < j; k++) out[k] = null;
    } else {
      // Not one sentence (a number beside a heading, say): each word on its own.
      for (let k = i; k < j; k++) if (typeof out[k] === "string") out[k] = tr(out[k] as string);
    }
    i = j;
  }
  return out;
}

/** Put a real element's wording into the chosen language. Components pass through. */
export function localize(type: unknown, props: any, fixedChildren: boolean) {
  // Links are drawn by the router, so their words are caught here.
  if (lang !== "am" || !props || (typeof type !== "string" && type !== Link && type !== NavLink)) return props;
  const next = { ...props };
  const { children } = props;
  // A choice without a value takes its label as the value: keep that in English.
  if (type === "option" && next.value === undefined) next.value = Array.isArray(children) ? children.join("") : children;
  for (const name of SPOKEN) if (typeof next[name] === "string") next[name] = tr(next[name]);
  if (typeof children === "string") next.children = tr(children);
  else if (Array.isArray(children)) {
    next.children = fixedChildren ? sentences(children) : children.map((c) => (typeof c === "string" ? tr(c) : c));
  }
  return next;
}
