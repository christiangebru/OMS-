import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import clsx from "clsx";
import { apiJson, ApiError } from "@/lib/api";
import { doneMessage } from "@/lib/doneMessage";
import { fieldName } from "@/components/ui/Floating";
import { NavIcon, type IconName } from "@/components/Layout/NavIcon";

type Undo = () => Promise<unknown>;
type Toast = { id: number; message: string; tone: "ok" | "err" | "info"; undo?: Undo; ms: number; leaving?: boolean };

const LEAVE_MS = 180;

/** The drawing says what kind of thing happened before the words are read. */
function toastIcon({ tone, message, undo }: Toast): IconName {
  if (tone === "err") return "alert";
  if (/^undone|put back/i.test(message)) return "undo";
  if (/delet|removed|cancelled/i.test(message)) return "trash";
  if (/payment/i.test(message)) return "payroll";
  if (/passcode/i.test(message)) return "lock";
  return tone === "ok" || undo ? "check" : "info";
}

const ToastCtx = createContext<{
  push: (message: string, tone?: Toast["tone"]) => void;
} | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  /** The automatic message waits a moment, so a page's own wording can replace it. */
  const pending = useRef<{ timer: number; message: string; undo?: Undo } | null>(null);
  /** A move made of two steps is undone as one. */
  const chain = useRef<{ tokens: string[]; at: number }>({ tokens: [], at: 0 });

  const remove = useCallback((id: number) => {
    setToasts((prev) => prev.map((t) => (t.id === id ? { ...t, leaving: true } : t)));
    window.setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), LEAVE_MS);
  }, []);
  const show = useCallback((message: string, tone: Toast["tone"], undo?: Undo) => {
    const id = Date.now() + Math.random();
    const ms = undo ? 9000 : tone === "err" ? 7000 : 3500;
    // One message about an action at a time, and never the same words twice.
    setToasts((prev) => [...prev.filter((t) => !t.undo && t.message !== message).slice(-1), { id, message, tone, undo, ms }]);
    window.setTimeout(() => remove(id), ms);
  }, [remove]);

  const push = useCallback(
    (message: string, tone: Toast["tone"] = "info") => {
      const auto = pending.current;
      if (auto && tone !== "err") {
        window.clearTimeout(auto.timer);
        pending.current = null;
        show(message, tone, auto.undo);
      } else show(message, tone);
    },
    [show]
  );

  useEffect(() => {
    const onDone = (e: Event) => {
      const detail = (e as CustomEvent).detail as { method: string; path: string; data: any };
      const message = doneMessage(detail);
      if (!message) return;
      let undo: Undo | undefined;
      if (detail.data?.undo) {
        const near = Date.now() - chain.current.at < 4000;
        const tokens = [...(near ? chain.current.tokens : []), String(detail.data.undo)];
        chain.current = { tokens, at: Date.now() };
        undo = async () => {
          for (const token of [...tokens].reverse()) await apiJson(`/api/undo/${token}`, { method: "POST" });
        };
      } else {
        const cancelled = detail.path.match(/^\/api\/orders\/([^/]+)\/cancel/);
        if (cancelled) undo = () => apiJson(`/api/orders/${cancelled[1]}/restore`, { method: "POST", body: "{}" });
      }
      if (pending.current) window.clearTimeout(pending.current.timer);
      const timer = window.setTimeout(() => {
        pending.current = null;
        show(message, "ok", undo);
      }, 80);
      pending.current = { timer, message, undo };
    };
    window.addEventListener("loom:done", onDone);
    return () => window.removeEventListener("loom:done", onDone);
  }, [show]);

  // A field left empty is pointed out in LOOM's own message, not the browser's bubble.
  useEffect(() => {
    let told = false;
    const onInvalid = (e: Event) => {
      e.preventDefault();
      if (told) return;
      told = true;
      window.setTimeout(() => (told = false), 50);
      const input = e.target as HTMLInputElement;
      // A drop-down or date keeps its value in a hidden box right after its button.
      const field = (input.dataset.pick === undefined ? input : input.previousElementSibling) as HTMLElement;
      field.focus();
      field.classList.remove("shake");
      void field.offsetWidth;
      field.classList.add("shake");
      const name = fieldName(field) || (input.placeholder ?? "");
      show(input.validity.valueMissing ? (name ? `Fill in: ${name}` : "Fill in the marked field.") : input.validationMessage, "err");
    };
    document.addEventListener("invalid", onInvalid, true);
    return () => document.removeEventListener("invalid", onInvalid, true);
  }, [show]);

  async function runUndo(toast: Toast) {
    remove(toast.id);
    chain.current = { tokens: [], at: 0 };
    try {
      await toast.undo!();
    } catch (e) {
      show(e instanceof ApiError ? e.message : "Could not undo", "err");
    } finally {
      window.dispatchEvent(new Event("loom:changed"));
    }
  }

  const value = useMemo(() => ({ push }), [push]);

  return (
    <ToastCtx.Provider value={value}>
      {children}
      {/* Phones: under the top bar, clear of the buttons. Computers: bottom right. */}
      <div className="pointer-events-none fixed inset-x-0 top-[calc(env(safe-area-inset-top)+4.25rem)] z-[70] mx-auto flex w-[min(94vw,380px)] flex-col gap-2 print:hidden lg:inset-x-auto lg:bottom-5 lg:right-5 lg:top-auto">
        {toasts.map((t) => (
          <ToastCard key={t.id} toast={t} onClose={() => remove(t.id)} onUndo={() => void runUndo(t)} />
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

function ToastCard({ toast: t, onClose, onUndo }: { toast: Toast; onClose: () => void; onUndo: () => void }) {
  const from = useRef<{ x: number; y: number } | null>(null);
  const icon = toastIcon(t);
  const bad = t.tone === "err";
  return (
    <div
      role={bad ? "alert" : "status"}
      onTouchStart={(e) => (from.current = { x: e.touches[0].clientX, y: e.touches[0].clientY })}
      onTouchEnd={(e) => {
        const start = from.current;
        from.current = null;
        if (!start) return;
        const end = e.changedTouches[0];
        if (Math.abs(end.clientX - start.x) > 60 || start.y - end.clientY > 24) onClose();
      }}
      className={clsx(
        "pointer-events-auto relative flex min-h-14 items-center gap-3 overflow-hidden rounded-2xl py-2 pl-2.5 pr-1 glass",
        bad ? "glass-bad" : t.tone === "ok" && "glass-good",
        t.leaving ? "toast-out" : "toast-in"
      )}
    >
      <span className={clsx("pop-in flex h-9 w-9 shrink-0 items-center justify-center rounded-full", bad ? "bg-red-700 text-white" : t.tone === "info" && !t.undo ? "bg-accent-soft text-accent" : "bg-accent text-white")}>
        <NavIcon name={icon} className={clsx("h-5 w-5", icon === "check" && "draw")} />
      </span>
      <span className="min-w-0 flex-1 text-sm font-semibold text-ink">{t.message}</span>
      {t.undo && (
        <button type="button" onClick={onUndo} className="flex min-h-11 shrink-0 items-center gap-1 rounded-control px-2.5 text-sm font-bold text-accent hover:bg-accent-soft">
          <NavIcon name="undo" className="h-4 w-4" />
          Undo
        </button>
      )}
      <button type="button" aria-label="Close" onClick={onClose} className="flex h-11 w-9 shrink-0 items-center justify-center text-ink-faint hover:text-ink">
        <NavIcon name="close" className="h-4 w-4" />
      </button>
      {t.undo && <span aria-hidden className="time-left absolute inset-x-0 bottom-0 h-[3px] bg-accent" style={{ animationDuration: `${t.ms}ms` }} />}
    </div>
  );
}

export function useToast() {
  const ctx = useContext(ToastCtx);
  if (!ctx) throw new Error("useToast must be used within ToastProvider");
  return ctx;
}
