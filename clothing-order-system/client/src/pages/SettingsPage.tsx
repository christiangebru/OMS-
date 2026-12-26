import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Outlet, useLocation, useNavigate } from "react-router-dom";
import { apiJson, describeApiError } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import type { AuthUser } from "@/lib/types";
import { canSee, isManagerRole, roleLabel } from "@/lib/roles";
import { Button } from "@/components/ui/Button";
import { Tabs } from "@/components/ui/FilterChips";
import { NavIcon, type IconName } from "@/components/Layout/NavIcon";
import { lang, toggleLang } from "@/lib/i18n";
import { PasscodeCard } from "@/components/Passcode";
import { forgetPasscode, passcodeFor } from "@/lib/passcodes";

/** Management lives here: each tab is the page itself. */
export function SettingsPage() {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const role = user?.role;
  const tabs = [
    { id: "general", label: "General", show: true },
    { id: "reports", label: "Reports", show: isManagerRole(role) },
    { id: "staff", label: "Staff", show: canSee(role, "staff") },
    { id: "prices", label: "Prices", show: canSee(role, "pricing") },
    { id: "logins", label: "Logins", show: canSee(role, "users") },
    { id: "system", label: "System", show: isManagerRole(role) }
  ]
    .filter((t) => t.show)
    .map((t) => ({ ...t, icon: <NavIcon name={t.id as IconName} className="h-4 w-4" /> }));
  const tab = pathname.split("/")[2] || "general";

  return (
    <div className="space-y-5">
      {tabs.length > 1 && (
        <div className="print:hidden">
          <Tabs options={tabs} value={tab} onChange={(id) => navigate(id === "general" ? "/settings" : `/settings/${id}`)} />
        </div>
      )}
      <Outlet />
    </div>
  );
}

function Card({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="ui-card p-5">
      <h2 className="text-base font-semibold text-ink">{title}</h2>
      {hint && <p className="text-sm text-ink-muted">{hint}</p>}
      <div className="mt-3 space-y-2">{children}</div>
    </section>
  );
}

/** Change your own username, email or password. */
export function AccountCard() {
  const { user, refreshMe, begin } = useAuth();
  const [form, setForm] = useState({ username: user?.username || "", email: user?.email || "", current: "", next: "" });
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function saveAccount(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setNote(null);
    try {
      const saved = await apiJson<{ user: AuthUser; token?: string }>("/api/auth/account", { method: "POST", body: JSON.stringify(form) });
      if (saved.token) begin({ token: saved.token, user: saved.user });
      // A new password ends every passcode of this login.
      const ended = Boolean(form.next) && Boolean(user && passcodeFor(user.id));
      if (user && ended) forgetPasscode(user.id);
      setForm((f) => ({ ...f, current: "", next: "" }));
      await refreshMe();
      setNote({ ok: true, text: ended ? "Saved. Set your passcode again." : "Saved." });
    } catch (err) {
      setNote({ ok: false, text: describeApiError(err, "Could not save your details") });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="Your account" hint={`${user?.name} · ${roleLabel(user?.role)}`}>
      <form onSubmit={saveAccount} className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="ui-label">Username</span>
          <input className="ui-input" autoComplete="username" autoCapitalize="none" spellCheck={false} required value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} />
        </label>
        <label className="block">
          <span className="ui-label">Email</span>
          <input className="ui-input" type="email" autoComplete="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
        </label>
        <label className="block">
          <span className="ui-label">New password (leave empty to keep)</span>
          <input className="ui-input" type="password" autoComplete="new-password" minLength={8} value={form.next} onChange={(e) => setForm({ ...form, next: e.target.value })} />
        </label>
        <label className="block">
          <span className="ui-label">Current password</span>
          <input className="ui-input" type="password" autoComplete="current-password" required value={form.current} onChange={(e) => setForm({ ...form, current: e.target.value })} />
        </label>
        {note && <p role="status" className={`text-sm sm:col-span-2 ${note.ok ? "text-accent" : "text-red-700"}`}>{note.text}</p>}
        <div className="sm:col-span-2">
          <Button type="submit" disabled={busy}>Save changes</Button>
        </div>
      </form>
    </Card>
  );
}

export function SettingsGeneral() {
  const { user, logout } = useAuth();

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Card title="Language">
        <div className="flex min-h-12 items-center justify-between gap-3 rounded-control bg-canvas px-4 text-sm font-medium text-ink">
          Language of the app
          <Button type="button" variant="secondary" size="sm" onClick={toggleLang}>
            {lang === "am" ? "Switch to English" : "ወደ አማርኛ ቀይር"}
          </Button>
        </div>
      </Card>

      <PasscodeCard />
      {!canSee(user?.role, "users") && <AccountCard />}
      <Button type="button" variant="secondary" className="w-full" onClick={() => logout()}>Log out</Button>
    </div>
  );
}

export function SettingsSystem() {
  const [state, setState] = useState<{ api: string; db: string }>({ api: "Checking…", db: "Checking…" });
  useEffect(() => {
    apiJson<{ commit?: string }>("/version")
      .then((v) => setState((s) => ({ ...s, api: `Connected · version ${(v.commit || "local").slice(0, 7)}` })))
      .catch(() => setState((s) => ({ ...s, api: "Cannot reach the server" })));
    apiJson<{ ok?: boolean }>("/ready")
      .then((r) => setState((s) => ({ ...s, db: r.ok ? "Up to date" : "Needs attention" })))
      .catch(() => setState((s) => ({ ...s, db: "Needs attention" })));
  }, []);

  return (
    <div className="mx-auto max-w-3xl">
      <Card title="System health">
        <dl className="space-y-2 text-sm">
          {[["Server", state.api], ["Database", state.db]].map(([k, v]) => (
            <div key={k} className="flex justify-between gap-3 rounded-control bg-canvas px-4 py-3">
              <dt className="text-ink-muted">{k}</dt>
              <dd className="font-medium text-ink">{v}</dd>
            </div>
          ))}
        </dl>
      </Card>
    </div>
  );
}
