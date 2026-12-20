import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import clsx from "clsx";
import { apiJson, ApiError } from "@/lib/api";
import { doneMessage } from "@/lib/doneMessage";

type Undo = () => Promise<unknown>;
type Toast = { id: number; message: string; tone: "ok" | "err" | "info"; undo?: Undo };

const ToastCtx = createContext<{
  push: (message: string, tone?: Toast["tone"]) => void;
} | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  /** The automatic message waits a moment, so a page's own wording can replace it. */
  const pending = useRef<{ timer: number; message: string; undo?: Undo } | null>(null);
  /** A move made of two steps is undone as one. */
  const chain = useRef<{ tokens: string[]; at: number }>({ tokens: [], at: 0 });

  const remove = (id: number) => setToasts((prev) => prev.filter((t) => t.id !== id));
  const show = useCallback((message: string, tone: Toast["tone"], undo?: Undo) => {
    const id = Date.now() + Math.random();
    // One message about an action at a time.
    setToasts((prev) => [...prev.filter((t) => !t.undo).slice(-2), { id, message, tone, undo }]);
    window.setTimeout(() => remove(id), undo ? 9000 : 3500);
  }, []);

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
      <div className="pointer-events-none fixed inset-x-0 bottom-24 z-50 mx-auto flex w-[min(92vw,360px)] flex-col gap-2 lg:inset-x-auto lg:bottom-4 lg:right-4">
        {toasts.map((t) => (
          <div
            key={t.id}
            role="status"
            className={clsx(
              "animate-fade-in pointer-events-auto flex min-h-12 items-center justify-between gap-3 rounded-xl px-4 py-2 text-sm font-semibold shadow-lift",
              t.tone === "err" ? "bg-red-700 text-white" : "bg-ink text-white"
            )}
          >
            <span>
              {t.tone === "ok" && <span aria-hidden>✓ </span>}
              {t.message}
            </span>
            {t.undo && (
              <button type="button" onClick={() => void runUndo(t)} className="-mr-2 min-h-11 shrink-0 rounded-control px-3 font-bold text-amber-300">
                Undo
              </button>
            )}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastCtx);
  if (!ctx) throw new Error("useToast must be used within ToastProvider");
  return ctx;
}
