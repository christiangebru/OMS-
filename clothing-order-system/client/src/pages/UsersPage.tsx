import { Select } from "@/components/ui/Select";
import { askConfirm } from "@/components/ui/Confirm";
import { AccountCard } from "@/pages/SettingsPage";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { apiJson, describeApiError } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { PageHeader, ErrorState, Badge, Skeleton } from "@/components/ui/PageHeader";
import { Button } from "@/components/ui/Button";
import { formatDate } from "@/lib/format";

type LoginRole = "owner" | "admin" | "manager" | "reception";

interface LoginUser {
  _id: string;
  email: string;
  username: string;
  name: string;
  role: string;
  active: boolean;
  createdAt: string;
}

const ROLE_OPTIONS: Array<{ id: LoginRole; label: string; hint: string }> = [
  { id: "owner", label: "Owner", hint: "Everything, including revenue and business totals" },
  { id: "admin", label: "Admin", hint: "Logins, orders and the workshop; no business totals" },
  { id: "manager", label: "Manager", hint: "The workshop: floor, assign, off-site, scanning; no money" },
  { id: "reception", label: "Staff", hint: "Front desk: orders, customers, payments, hand over" }
];

function roleLabel(role: string) {
  return ROLE_OPTIONS.find((r) => r.id === role)?.label || role;
}

/** Owners add and manage logins. Workers are staff records, not logins. */
export function UsersPage() {
  const { user: me } = useAuth();
  const [users, setUsers] = useState<LoginUser[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ name: "", username: "", email: "", role: "manager" as LoginRole, password: "" });
  const [editing, setEditing] = useState<string | null>(null);
  const [edit, setEdit] = useState({ name: "", username: "", email: "", password: "" });
  // Only an owner can make or change an owner login.
  const isOwner = me?.role === "owner";
  const options = ROLE_OPTIONS.filter((r) => isOwner || r.id !== "owner");

  const load = useCallback(async () => {
    try {
      setUsers(await apiJson<LoginUser[]>("/api/users"));
      setErr(null);
    } catch (e) {
      setErr(describeApiError(e, "Could not load logins"));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function create(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    setOk(null);
    try {
      await apiJson("/api/users", { method: "POST", body: JSON.stringify(form) });
      setOk(`Login created for ${form.name}`);
      setForm({ name: "", username: "", email: "", role: "manager", password: "" });
      await load();
    } catch (e2) {
      setErr(describeApiError(e2, "Could not create login"));
    } finally {
      setBusy(false);
    }
  }

  async function update(u: LoginUser, data: Record<string, unknown>, done: string) {
    setBusy(true);
    setErr(null);
    setOk(null);
    try {
      await apiJson(`/api/users/${u._id}`, { method: "PATCH", body: JSON.stringify(data) });
      setOk(done);
      
      setEditing(null);
      await load();
    } catch (e) {
      setErr(describeApiError(e, "Could not update login"));
    } finally {
      setBusy(false);
    }
  }

  async function removeLogin(u: { _id: string; name: string }) {
    if (!(await askConfirm({ title: `Delete the login for ${u.name}?`, body: "This cannot be undone.", action: "Delete", danger: true }))) return;
    setBusy(true);
    setErr(null);
    try {
      await apiJson(`/api/users/${u._id}`, { method: "DELETE" });
      setUsers((list) => (list ? list.filter((x) => x._id !== u._id) : list));
    } catch (e) {
      setErr(describeApiError(e, "Could not delete this login"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Logins"
        hint="Who can sign in. Workers don't need a login — they are managed under Staff."
      />
      <AccountCard />
      {err && <ErrorState message={err} />}
      {ok && <p className="glass-note glass-good rise rounded-2xl px-4 py-3 text-sm font-semibold text-accent">{ok}</p>}

      <form onSubmit={create} className="ui-card grid gap-3 p-5 sm:grid-cols-2">
        <p className="text-sm font-semibold text-ink sm:col-span-2">Add a login</p>
        <label className="text-sm">
          <span className="ui-label">Name</span>
          <input
            required
            className="ui-input"
            value={form.name}
            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
          />
        </label>
        <label className="text-sm">
          <span className="ui-label">Username (to sign in)</span>
          <input
            required
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            className="ui-input"
            value={form.username}
            onChange={(e) => setForm((f) => ({ ...f, username: e.target.value }))}
          />
        </label>
        <label className="text-sm">
          <span className="ui-label">Email</span>
          <input
            required
            type="email"
            autoComplete="off"
            className="ui-input"
            value={form.email}
            onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
          />
        </label>
        <label className="text-sm">
          <span className="ui-label">Role</span>
          <Select
            className="ui-input"
            value={form.role}
            onChange={(e) => setForm((f) => ({ ...f, role: e.target.value as LoginRole }))}
          >
            {options.map((r) => (
              <option key={r.id} value={r.id}>
                {r.label} — {r.hint}
              </option>
            ))}
          </Select>
        </label>
        <label className="text-sm">
          <span className="ui-label">Starting password (8+ characters)</span>
          <input
            required
            minLength={8}
            type="password"
            autoComplete="new-password"
            className="ui-input"
            value={form.password}
            onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
          />
        </label>
        <div className="sm:col-span-2">
          <Button type="submit" disabled={busy}>
            {busy ? "Saving…" : "Add login"}
          </Button>
        </div>
      </form>

      {!users ? (
        <Skeleton className="h-32" />
      ) : (
        <ul className="ui-card divide-y divide-line">
          {users.map((u) => {
            const self = u._id === me?.id;
            const locked = !isOwner && u.role === "owner";
            return (
              <li key={u._id} className="space-y-2 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-medium text-ink">
                      {u.name} {self && <span className="text-xs text-ink-muted">(you)</span>}
                    </p>
                    <p className="text-xs text-ink-muted">
                      <span className="font-semibold text-ink">{u.username}</span> · {u.email} · added {formatDate(u.createdAt)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {!u.active && <Badge tone="urgent">Switched off</Badge>}
                    <Select
                      aria-label={`Role for ${u.name}`}
                      className="ui-input mt-0 w-auto"
                      value={u.role}
                      disabled={busy || self || locked}
                      onChange={(e) => update(u, { role: e.target.value }, `${u.name} is now ${roleLabel(e.target.value)}`)}
                    >
                      {!options.some((r) => r.id === u.role) && <option value={u.role}>{roleLabel(u.role)}</option>}
                      {options.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.label}
                        </option>
                      ))}
                    </Select>
                  </div>
                </div>
                {locked ? (
                  <p className="text-xs text-ink-muted">Only an owner can change an owner login.</p>
                ) : (
                <div className="flex flex-wrap gap-2">
                  {!self && (
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      disabled={busy}
                      onClick={() => {
                        setEditing(editing === u._id ? null : u._id);
                        setEdit({ name: u.name, username: u.username || "", email: u.email, password: "" });
                      }}
                    >
                      {editing === u._id ? "Close" : "Edit"}
                    </Button>
                  )}
                  {!self && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      onClick={() =>
                        update(
                          u,
                          { active: !u.active },
                          u.active ? `${u.name} can no longer sign in` : `${u.name} can sign in again`
                        )
                      }
                    >
                      {u.active ? "Switch off login" : "Switch login back on"}
                    </Button>
                  )}
                  {!self && (
                    <Button type="button" size="sm" variant="ghost" className="text-red-700" disabled={busy} onClick={() => void removeLogin(u)}>
                      Delete
                    </Button>
                  )}
                </div>
                )}
                {editing === u._id && (
                  <form
                    className="grid gap-3 rounded-control bg-canvas p-3 sm:grid-cols-2"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const { password, ...rest } = edit;
                      await update(u, password ? { ...rest, password } : rest, `Saved changes for ${edit.name}`);
                    }}
                  >
                    <label className="block">
                      <span className="ui-label">Name</span>
                      <input className="ui-input" required value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
                    </label>
                    <label className="block">
                      <span className="ui-label">Username</span>
                      <input className="ui-input" required autoComplete="off" autoCapitalize="none" spellCheck={false} value={edit.username} onChange={(e) => setEdit({ ...edit, username: e.target.value })} />
                    </label>
                    <label className="block">
                      <span className="ui-label">Email</span>
                      <input className="ui-input" required type="email" autoComplete="off" value={edit.email} onChange={(e) => setEdit({ ...edit, email: e.target.value })} />
                    </label>
                    <label className="block">
                      <span className="ui-label">New password (leave empty to keep)</span>
                      <input className="ui-input" type="password" minLength={8} autoComplete="new-password" value={edit.password} onChange={(e) => setEdit({ ...edit, password: e.target.value })} />
                    </label>
                    <div className="sm:col-span-2">
                      <Button type="submit" size="sm" disabled={busy}>
                        Save changes
                      </Button>
                    </div>
                  </form>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
