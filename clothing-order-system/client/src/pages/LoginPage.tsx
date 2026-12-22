import { FormEvent, useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import { PasscodePad, removeSavedPasscode } from "@/components/Passcode";
import { savedPasscodes, type SavedPasscode } from "@/lib/passcodes";
import { roleLabel } from "@/lib/roles";
import { NavIcon } from "@/components/Layout/NavIcon";
import { useAuth } from "@/context/AuthContext";
import { ApiError } from "@/lib/api";
import { Button } from "@/components/ui/Button";
import { TibebBand } from "@/components/TibebBand";
import wordmark from "@/assets/hirco-dynamics.png";
import { Logo } from "@/components/Logo";
import symbol from "@/assets/hirco-symbol.png";

/** "from Hirco Dynamics", in one quiet tone (the pictures are painted black, or white with invert). */
function FromHirco({ className }: { className: string }) {
  return (
    <div className={`flex flex-col items-center gap-1.5 [&_img]:brightness-0 ${className}`}>
      <span className="text-[10px] lg:text-xs">from</span>
      <div className="flex items-center gap-2">
        <img src={symbol} alt="" width={382} height={340} className="h-6 w-auto lg:h-7" />
        <span className="h-6 w-px bg-current opacity-60 lg:h-7" aria-hidden="true" />
        <p className="flex items-start gap-0.5">
          <img src={wordmark} alt="Hirco Dynamics" width={1180} height={334} className="h-auto w-[5.25rem] lg:w-24" />
          <span className="text-[6px] leading-none">™</span>
        </p>
      </div>
    </div>
  );
}

function Face({ name, className }: { name: string; className: string }) {
  const letters = name.split(" ").slice(0, 2).map((w) => w.charAt(0)).join("").toUpperCase();
  return <span aria-hidden className={`flex shrink-0 items-center justify-center rounded-full bg-accent font-semibold text-white ${className}`}>{letters}</span>;
}

export function LoginPage() {
  const { user, login, loginWithPasscode, loading, sessionError } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [slow, setSlow] = useState(false);
  // People with a passcode on this device get the number pad first.
  const [people, setPeople] = useState(savedPasscodes);
  const [person, setPerson] = useState<SavedPasscode | null>(() => (people.length === 1 ? people[0] : null));
  const [byPassword, setByPassword] = useState(false);
  /** Asked for a passcode, but this device has none yet: the password comes first. */
  const [wantPasscode, setWantPasscode] = useState(false);
  const [round, setRound] = useState(0);
  const quick = people.length > 0 && !byPassword;

  // The server sleeps when unused: say so instead of looking stuck.
  useEffect(() => {
    if (!busy) return setSlow(false);
    const timer = setTimeout(() => setSlow(true), 4000);
    return () => clearTimeout(timer);
  }, [busy]);

  if (!loading && user) return <Navigate to="/" replace />;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await login(email, password, wantPasscode);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not sign in. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  async function onCode(code: string) {
    if (!person) return;
    setError(null);
    setBusy(true);
    try {
      await loginWithPasscode(person, code);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not sign in. Check your connection and try again.");
      setRound((r) => r + 1);
      // The passcode is gone for good: only the password is left.
      const left = savedPasscodes();
      if (!left.some((p) => p.userId === person.userId)) {
        setPeople(left);
        setPerson(null);
        setByPassword(true);
      }
    } finally {
      setBusy(false);
    }
  }

  function choose(p: SavedPasscode | null) {
    setPerson(p);
    setError(null);
    setRound((r) => r + 1);
  }

  function usePassword() {
    setByPassword(true);
    setError(null);
  }

  const problem = error || sessionError;

  return (
    <div className="flex min-h-screen flex-col bg-canvas lg:flex-row">
      <aside className="flex bg-accent-hover text-white lg:w-[46%]">
        <div className={`flex flex-1 flex-col items-center px-8 lg:py-8 ${quick ? "py-6" : "py-8"}`}>
          <div className={`flex flex-1 items-center ${quick ? "lg:py-4" : "py-4"}`}>
            <h1>
              <Logo onDark className={`max-w-full lg:w-80 ${quick ? "w-44" : "w-64"}`} />
            </h1>
          </div>
          <FromHirco className="hidden text-white opacity-40 lg:flex [&_img]:invert" />
        </div>
        <TibebBand vertical className="hidden w-12 shrink-0 lg:block" />
      </aside>
      <TibebBand thin={quick} className={`w-full shrink-0 lg:hidden ${quick ? "mt-1.5 h-5 text-accent opacity-40" : "h-12"}`} />

      <main className="flex flex-1 items-start justify-center px-6 py-8 sm:px-10 lg:items-center">
        <div className="w-full max-w-sm">
          {quick && !person && (
            <div className="rise">
              <h2 className="text-center text-xl font-semibold text-ink">Who is signing in?</h2>
              <ul className="mt-5 space-y-2">
                {people.map((p) => (
                  <li key={p.userId}>
                    <button type="button" onClick={() => choose(p)} className="ui-card flex min-h-16 w-full items-center gap-3 px-4 text-left transition hover:border-accent/40 active:scale-[0.98]">
                      <Face name={p.name} className="h-11 w-11 text-sm" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-semibold text-ink">{p.name}</span>
                        <span className="block text-xs text-ink-muted">{roleLabel(p.role)}</span>
                      </span>
                      <span aria-hidden className="text-xl text-ink-faint">›</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {quick && person && (
            <div key={person.userId} className="rise text-center">
              <Face name={person.name} className="mx-auto h-16 w-16 text-xl" />
              <h2 className="mt-3 text-xl font-semibold text-ink">{person.name}</h2>
              <p className={`mb-1 min-h-6 text-sm ${problem ? "text-red-700" : "text-ink-muted"}`} role={problem ? "alert" : undefined}>
                {problem || (busy ? (slow ? "The server is waking up. This can take a minute." : "Signing in…") : "Enter your passcode")}
              </p>
              <PasscodePad round={round} busy={busy} wrong={Boolean(error)} onDone={(code) => void onCode(code)} />
              <div className="mt-3 flex flex-wrap justify-center gap-x-1">
                <Button type="button" variant="ghost" disabled={busy} onClick={usePassword}>Use a password</Button>
                {people.length > 1 && (
                  <Button type="button" variant="ghost" disabled={busy} onClick={() => choose(null)}>Someone else</Button>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  disabled={busy}
                  onClick={async () => {
                    if (!(await removeSavedPasscode(person))) return;
                    const left = savedPasscodes();
                    setPeople(left);
                    choose(left.length === 1 ? left[0] : null);
                  }}
                >
                  Remove from this device
                </Button>
              </div>
            </div>
          )}
          {quick && !person && (
            <Button type="button" variant="ghost" className="mt-4 w-full" onClick={usePassword}>
              <NavIcon name="logins" /> Use a password
            </Button>
          )}
          {!quick && (
          <form className="rise space-y-5" onSubmit={onSubmit}>
            <div>
              <label className="block text-sm font-medium text-ink" htmlFor="email">
                Username
              </label>
              <input
                id="email"
                type="text"
                spellCheck={false}
                autoComplete="username"
                autoCapitalize="none"
                autoFocus
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="ui-input !min-h-12 !text-base"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-ink" htmlFor="password">
                Password
              </label>
              <div className="relative">
                <input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="ui-input !min-h-12 !pr-20 !text-base"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-pressed={showPassword}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute bottom-0 right-0 h-12 px-4 text-sm font-medium text-accent"
                >
                  {showPassword ? "Hide" : "Show"}
                </button>
              </div>
            </div>

            {problem && (
              <p className="rounded-control bg-red-50 p-3 text-sm text-red-800" role="alert">
                {problem}
              </p>
            )}

            <Button type="submit" size="lg" className="w-full gap-2.5" disabled={busy} aria-busy={busy}>
              {busy && (
                <span aria-hidden className="h-5 w-5 shrink-0 animate-spin rounded-full border-2 border-current border-t-transparent" />
              )}
              {busy ? "Signing in…" : "Sign in"}
            </Button>
            {slow && (
              <p className="text-center text-sm text-ink-muted" role="status">
                The server is waking up. This can take a minute.
              </p>
            )}
            {wantPasscode ? (
              <p className="glass-note glass-good rise flex items-center gap-3 rounded-2xl px-4 py-3 text-sm font-semibold text-accent" role="status">
                <NavIcon name="lock" className="h-5 w-5 shrink-0" />
                <span>Sign in with your password once. Then you choose your 4 digits.</span>
              </p>
            ) : (
              <Button
                type="button"
                variant="ghost"
                className="w-full"
                disabled={busy}
                onClick={() => {
                  setError(null);
                  if (people.length) setByPassword(false);
                  else setWantPasscode(true);
                }}
              >
                <NavIcon name="lock" /> Use a passcode
              </Button>
            )}
          </form>
          )}
        </div>
      </main>
      <FromHirco className="pb-8 text-ink opacity-40 lg:hidden" />
    </div>
  );
}
