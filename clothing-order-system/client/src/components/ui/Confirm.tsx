import { useEffect, useState } from "react";
import { Button } from "./Button";
import { Sheet } from "./Sheet";
import { NavIcon } from "@/components/Layout/NavIcon";

type Question = { title: string; body?: string; action: string; keep?: string; danger?: boolean };
type Asked = Question & { answer: (yes: boolean) => void };

let show: ((q: Asked) => void) | null = null;

/** Ask before something that is hard to take back. Resolves to true only on the action button. */
export function askConfirm(question: Question): Promise<boolean> {
  return new Promise((resolve) => {
    if (show) show({ ...question, answer: resolve });
    else resolve(window.confirm([question.title, question.body].filter(Boolean).join("\n")));
  });
}

export function ConfirmHost() {
  const [asked, setAsked] = useState<Asked | null>(null);
  useEffect(() => {
    show = (q) =>
      setAsked((before) => {
        before?.answer(false);
        return q;
      });
    return () => {
      show = null;
    };
  }, []);
  if (!asked) return null;
  const answer = (yes: boolean) => {
    setAsked(null);
    asked.answer(yes);
  };
  return (
    <Sheet label={asked.title} onClose={() => answer(false)}>
      <div className="text-center">
        <span className={`pop-in mx-auto flex h-14 w-14 items-center justify-center rounded-full ${asked.danger ? "bg-red-50 text-red-700" : "bg-accent-soft text-accent"}`}>
          <NavIcon name={asked.danger ? "trash" : "question"} className="h-7 w-7" />
        </span>
        <h2 className="mt-4 text-lg font-semibold text-ink">{asked.title}</h2>
        {asked.body && <p className="mt-1 text-sm text-ink-muted">{asked.body}</p>}
      </div>
      <div className="mt-6 grid grid-cols-2 gap-2">
        <Button type="button" variant="secondary" onClick={() => answer(false)}>
          {asked.keep || "Keep it"}
        </Button>
        <Button type="button" variant={asked.danger ? "danger" : "primary"} onClick={() => answer(true)}>
          {asked.action}
        </Button>
      </div>
    </Sheet>
  );
}
