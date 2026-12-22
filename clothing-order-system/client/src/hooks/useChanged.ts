import { useEffect, useRef, useState } from "react";

/** Re-read the screen after an undo from the pop-up, or once the server is back in reach. */
export function useChanged(load: () => void | Promise<unknown>) {
  const saved = useRef(load);
  saved.current = load;
  useEffect(() => {
    const run = () => void saved.current();
    window.addEventListener("loom:changed", run);
    return () => window.removeEventListener("loom:changed", run);
  }, []);
}

/** The same, as a number to put in an effect's dependencies. */
export function useChangedCount() {
  const [count, setCount] = useState(0);
  useChanged(() => setCount((n) => n + 1));
  return count;
}
