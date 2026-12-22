import { useCallback, useEffect, useState } from "react";
import clsx from "clsx";
import { apiJson, ApiError } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { Button } from "@/components/ui/Button";
import { Sheet } from "@/components/ui/Sheet";
import { askConfirm } from "@/components/ui/Confirm";
import { NavIcon } from "@/components/Layout/NavIcon";
import { declinePasscode, forgetPasscode, passcodeFor, rememberPasscode, type SavedPasscode } from "@/lib/passcodes";

const LENGTH = 4;

/** Four dots and a number pad. `onDone` gets the code; the caller clears it by changing `round`. */
export function PasscodePad({ onDone, busy, wrong, round }: { onDone: (code: string) => void; busy?: boolean; wrong?: boolean; round: number }) {
  const [code, setCode] = useState("");
  useEffect(() => setCode(""), [round]);

  const press = useCallback(
    (key: string) => {
      if (busy) return;
      if (key === "back") return setCode((c) => c.slice(0, -1));
      if (code.length >= LENGTH) return;
      const next = code + key;
      setCode(next);
      try {
        navigator.vibrate?.(8);
      } catch {
        /* unsupported */
      }
      if (next.length === LENGTH) onDone(next);
    },
    [busy, code, onDone]
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === "INPUT" || e.metaKey || e.ctrlKey || e.altKey) return;
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === "Backspace") press("back");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [press]);

  return (
    <div>
      <div key={wrong ? `wrong-${round}` : "dots"} role="status" aria-label={`${code.length} of ${LENGTH} digits`} className={clsx("flex h-10 items-center justify-center gap-4", wrong && !code && "shake")}>
        {Array.from({ length: LENGTH }, (_, i) => (
          <span
            key={i}
            className={clsx(
              "h-4 w-4 rounded-full border-2 transition-all duration-150",
              i < code.length ? "scale-110 border-accent bg-accent" : wrong && !code ? "border-red-600" : "border-line-strong",
              busy && "dot-wait"
            )}
            style={busy ? { animationDelay: `${i * 110}ms` } : undefined}
          />
        ))}
      </div>
      <div className="mx-auto mt-5 grid w-full max-w-[17rem] grid-cols-3 justify-items-center gap-3">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "back"].map((k) =>
          k ? (
            <button
              key={k}
              type="button"
              disabled={busy}
              aria-label={k === "back" ? "Delete" : k}
              onClick={() => press(k)}
              className={clsx(
                "flex h-[4.25rem] w-[4.25rem] items-center justify-center rounded-full text-2xl font-medium text-ink transition duration-100 active:scale-90 active:bg-accent active:text-white disabled:opacity-60",
                k !== "back" && "rounded-2xl border border-line bg-surface shadow-card hover:border-accent/40"
              )}
            >
              {k === "back" ? <NavIcon name="backspace" className="h-7 w-7" /> : k}
            </button>
          ) : (
            <span key="gap" />
          )
        )}
      </div>
    </div>
  );
}

/** Choose a code, type it again, and (when the session is not new) the password. */
export function PasscodeSetup({ offer, onClose }: { offer?: boolean; onClose: (made: boolean) => void }) {
  const { user } = useAuth();
  const [step, setStep] = useState<"offer" | "choose" | "again" | "password" | "done">(offer ? "offer" : "choose");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [round, setRound] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  function restart(message: string) {
    setErr(message);
    setCode("");
    setStep("choose");
    setRound((r) => r + 1);
  }

  async function save(chosen: string, typed?: string) {
    if (!user) return;
    setBusy(true);
    setErr("");
    try {
      const old = passcodeFor(user.id);
      const made = await apiJson<{ device: string; secret: string }>("/api/auth/passcode", {
        method: "POST",
        body: JSON.stringify({ code: chosen, password: typed })
      });
      if (!rememberPasscode(user, made)) {
        await drop(made);
        return restart("This browser cannot remember the passcode. Private browsing may be on.");
      }
      if (old) void drop(old).catch(() => {});
      setStep("done");
      window.setTimeout(() => onClose(true), 1300);
    } catch (e) {
      const known = e instanceof ApiError ? e : null;
      if (known?.code === "need_password") {
        setStep("password");
        setErr(typed ? known.message : "");
      } else if (known?.status === 400) restart(known.message);
      else {
        restart(known && (known.status === 404 || known.status >= 500) ? "Passcodes are not ready on the server yet. Try again later." : known?.message || "Could not save the passcode");
      }
    } finally {
      setBusy(false);
    }
  }

  const title = {
    offer: "Sign in faster next time?",
    choose: "Choose a 4-digit passcode",
    again: "Type it once more",
    password: "Confirm with your password",
    done: "Passcode is ready"
  }[step];

  function close() {
    if (step === "offer" && user) declinePasscode(user.id);
    onClose(step === "done");
  }

  return (
    <Sheet label={title} onClose={close}>
      <div className="text-center">
        <span key={step === "done" ? "done" : "lock"} className={clsx("pop-in mx-auto flex h-14 w-14 items-center justify-center rounded-full", step === "done" ? "bg-accent text-white" : "bg-accent-soft text-accent")}>
          <NavIcon name={step === "done" ? "check" : "lock"} className={clsx("h-7 w-7", step === "done" && "draw")} />
        </span>
        <h2 className="mt-3 text-lg font-semibold text-ink">{title}</h2>
        {step === "offer" && <p className="mt-1 text-sm text-ink-muted">Use a 4-digit passcode on this device. Your password still works.</p>}
        <p role="alert" className="min-h-5 text-sm text-red-700">{err}</p>
      </div>

      {step === "offer" && (
        <div className="mt-4 grid gap-2">
          <Button type="button" size="lg" onClick={() => setStep("choose")}>Set a passcode</Button>
          <Button type="button" variant="ghost" onClick={close}>Not now</Button>
        </div>
      )}
      {(step === "choose" || step === "again") && (
        <>
          <PasscodePad
            round={round}
            busy={busy}
            wrong={Boolean(err)}
            onDone={(typed) => {
              if (step === "choose") {
                setCode(typed);
                setErr("");
                setStep("again");
                setRound((r) => r + 1);
              } else if (typed !== code) restart("The two codes were different. Choose again.");
              else void save(typed);
            }}
          />
          <Button type="button" variant="ghost" className="mt-3 w-full" onClick={close}>Cancel</Button>
        </>
      )}
      {step === "password" && (
        <form
          className="mt-2 space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void save(code, password);
          }}
        >
          <input className="ui-input" type="password" autoComplete="current-password" aria-label="Password" placeholder="Password" autoFocus required value={password} onChange={(e) => setPassword(e.target.value)} />
          <div className="grid grid-cols-2 gap-2">
            <Button type="button" variant="secondary" onClick={close}>Cancel</Button>
            <Button type="submit" disabled={busy}>{busy ? "Saving…" : "Confirm"}</Button>
          </div>
        </form>
      )}
    </Sheet>
  );
}

const drop = (p: { device: string; secret: string }) =>
  apiJson("/api/auth/passcode/remove", { method: "POST", skipAuthRedirect: true, body: JSON.stringify({ device: p.device, secret: p.secret }) });

/** Ask, then forget someone's passcode here and on the server. */
export async function removeSavedPasscode(p: SavedPasscode) {
  const yes = await askConfirm({ title: `Remove the passcode for ${p.name}?`, body: "The password is needed to sign in on this device.", action: "Remove", danger: true });
  if (!yes) return false;
  forgetPasscode(p.userId);
  await drop(p).catch(() => {}); // Without the secret the code is useless anyway.
  return true;
}

/** Settings: the passcode of this person on this device. */
export function PasscodeCard() {
  const { user } = useAuth();
  const [saved, setSaved] = useState(() => passcodeFor(user?.id));
  const [open, setOpen] = useState(false);
  return (
    <section className="ui-card flex flex-wrap items-center gap-4 p-5">
      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-accent-soft text-accent">
        <NavIcon name="lock" className="h-6 w-6" />
      </span>
      <div className="min-w-0 flex-1">
        <h2 className="text-base font-semibold text-ink">Passcode on this device</h2>
        <p className="text-sm text-ink-muted">{saved ? "On. Sign in here with 4 digits." : "Off. Sign in here with 4 digits instead of the password."}</p>
      </div>
      <div className="flex gap-2 max-sm:w-full">
        <Button type="button" className="max-sm:flex-1" variant={saved ? "secondary" : "primary"} onClick={() => setOpen(true)}>
          {saved ? "Change" : "Set a passcode"}
        </Button>
        {saved && (
          <Button type="button" variant="ghost" className="max-sm:flex-1" onClick={async () => (await removeSavedPasscode(saved)) && setSaved(undefined)}>
            Remove
          </Button>
        )}
      </div>
      {open && (
        <PasscodeSetup
          onClose={() => {
            setOpen(false);
            setSaved(passcodeFor(user?.id));
          }}
        />
      )}
    </section>
  );
}
