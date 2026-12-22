import { stageLabel } from "./format";

type Done = { method: string; path: string; data: any };

const RULES: Array<[RegExp, string]> = [
  [/^POST \/api\/orders\/[^/]+\/cancel/, "Order cancelled"],
  [/^POST \/api\/orders\/[^/]+\/restore/, "Order put back"],
  [/^POST \/api\/orders$/, "Order saved"],
  [/^PATCH \/api\/orders\//, "Order updated"],
  [/^DELETE \/api\/orders\//, "Order deleted"],
  [/^POST \/api\/payments\/order\/[^/]+\/hand-over/, "Handed over"],
  [/^POST \/api\/payments\//, "Payment recorded"],
  [/^DELETE \/api\/payments\//, "Payment removed"],
  [/^DELETE .*\/measurements\//, "Measurement deleted"],
  [/^POST .*\/measurements$/, "Measurement saved"],
  [/^POST \/api\/customers$/, "Customer saved"],
  [/^PATCH \/api\/customers\//, "Customer updated"],
  [/^DELETE \/api\/customers\//, "Customer deleted"],
  [/^POST \/api\/users$/, "Login added"],
  [/^PATCH \/api\/users\//, "Login updated"],
  [/^DELETE \/api\/users\//, "Login deleted"],
  [/^POST \/api\/staff$/, "Worker added"],
  [/^DELETE \/api\/staff\//, "Worker deleted"],
  [/^POST \/api\/staff\/[^/]+\/deactivate/, "Worker switched off"],
  [/^PATCH \/api\/staff\//, "Worker updated"],
  [/^POST \/api\/production\/items\/[^/]+\/receive/, "Received"],
  [/^POST \/api\/off-site\/items\/[^/]+\/send/, "Sent to the maker"],
  [/^POST \/api\/off-site\/items\/[^/]+\/back/, "Back from the maker"],
  [/^POST \/api\/auth\/passcode\/remove/, "Passcode removed"],
  [/^POST \/api\/auth\/account/, "Your details are saved"],
  [/^POST \/api\/undo\//, "Undone"]
];

/** What the pop-up says after an action, or null for quiet ones. */
export function doneMessage({ method, path, data }: Done): string | null {
  const route = `${method} ${path.split("?")[0]}`;
  if (/\/api\/(auth\/login|pricing\/quote|upload)|\/images/.test(route)) return null;
  // The passcode screen says it itself.
  if (/^POST \/api\/auth\/passcode$/.test(route)) return null;
  // The scanner already says what happened, in step names.
  if (/^POST \/api\/production\/scan/.test(route)) {
    return String(data?.message || "Moved").replace(/\b[A-Z]+(_[A-Z]+)+\b|\b(DESIGN|EMBROIDERY|FINISHING)\b/g, (s) => stageLabel(s));
  }
  return RULES.find(([re]) => re.test(route))?.[1] || (method === "DELETE" ? "Deleted" : "Saved");
}
