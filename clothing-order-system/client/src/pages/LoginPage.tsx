import { FormEvent, useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import { useAuth } from "@/context/AuthContext";
import { ApiError } from "@/lib/api";
import { Button } from "@/components/ui/Button";
import { TibebBand } from "@/components/TibebBand";
import wordmark from "@/assets/hirco-dynamics.png";
import loomLogo from "@/assets/loom-logo-light.png";
import symbol from "@/assets/hirco-symbol.png";

/** "from Hirco Dynamics", in one quiet tone (the pictures are painted black, or white with invert). */
function FromHirco({ className }: { className: string }) {
  return (
    <div className={`flex flex-col items-center gap-2 [&_img]:brightness-0 ${className}`}>
      <span className="text-xs lg:text-sm">from</span>
      <div className="flex items-center gap-3">
        <img src={symbol} alt="" width={382} height={340} className="h-10 w-auto lg:h-12" />
        <span className="h-10 w-px bg-current opacity-60 lg:h-12" aria-hidden="true" />
        <p className="flex items-start gap-0.5">
          <img src={wordmark} alt="Hirco Dynamics" width={1180} height={334} className="h-auto w-36 lg:w-40" />
          <span className="text-[9px] leading-none">™</span>
        </p>
      </div>
    </div>
  );
}

export function LoginPage() {
  const { user, login, loading, sessionError } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [slow, setSlow] = useState(false);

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
      await login(email, password);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not sign in. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  const problem = error || sessionError;

  return (
    <div className="flex min-h-screen flex-col bg-canvas lg:flex-row">
      <aside className="flex bg-accent-hover text-white lg:w-[46%]">
        <div className="flex flex-1 flex-col items-center px-8 py-8">
          <div className="flex flex-1 items-center py-4">
            <h1>
              <img src={loomLogo} alt="LOOM" width={862} height={262} className="h-auto w-64 max-w-full lg:w-96" />
            </h1>
          </div>
          <FromHirco className="hidden text-white opacity-70 lg:flex [&_img]:invert" />
        </div>
        <TibebBand vertical className="hidden w-12 shrink-0 lg:block" />
      </aside>
      <TibebBand className="h-12 w-full lg:hidden" />

      <main className="flex flex-1 items-start justify-center px-6 py-10 sm:px-10 lg:items-center">
        <div className="w-full max-w-sm">
          <form className="space-y-5" onSubmit={onSubmit}>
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
          </form>
        </div>
      </main>
      <FromHirco className="pb-8 text-ink opacity-70 lg:hidden" />
    </div>
  );
}
