import { useEffect, useRef } from "react";

/** Re-read the screen after something was undone from the pop-up. */
export function useChanged(load: () => void | Promise<unknown>) {
  const saved = useRef(load);
  saved.current = load;
  useEffect(() => {
    const run = () => void saved.current();
    window.addEventListener("loom:changed", run);
    return () => window.removeEventListener("loom:changed", run);
  }, []);
}
