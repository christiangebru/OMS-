/*
 * Phone behaviour that must work even if the screens themselves have stopped:
 * pull down to reload in the home-screen app, and no accidental zooming.
 */

const PULL = 90; // px of pull that reloads

const installed = () =>
  window.matchMedia("(display-mode: standalone)").matches ||
  (navigator as unknown as { standalone?: boolean }).standalone === true;

/** Is the finger inside something that itself still has room to scroll up? */
function scrolledInside(el: Element | null) {
  for (; el && el !== document.body; el = el.parentElement) {
    if (el.scrollTop > 0 || el.hasAttribute("data-side-panel") || el.id === "phone-menu") return true;
  }
  return false;
}

async function reload() {
  try {
    const regs = (await navigator.serviceWorker?.getRegistrations()) || [];
    await Promise.race([Promise.all(regs.map((r) => r.update())), new Promise((done) => setTimeout(done, 1500))]);
  } catch {
    /* reload anyway */
  }
  location.reload();
}

/** Something typed and not saved yet would be lost if a new version reloaded the page. */
const typing = () =>
  [...document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input:not([type=checkbox]):not([type=radio]), textarea")].some((e) => e.value);

/** An app left open for days never loads a page, so it never hears about a new version. */
function checkForUpdate() {
  if (document.hidden || typing()) return;
  navigator.serviceWorker
    ?.getRegistrations()
    .then((regs) => Promise.all(regs.map((r) => r.update())))
    .catch(() => {});
}

export function startPhoneShell() {
  document.addEventListener("visibilitychange", checkForUpdate);

  let from: number | null = null;
  let pulled = 0;
  let dot: HTMLDivElement | null = null;

  const clear = () => {
    from = null;
    pulled = 0;
    dot?.remove();
    dot = null;
  };

  document.addEventListener(
    "touchstart",
    (e) => {
      clear();
      if (!installed() || e.touches.length !== 1 || window.scrollY > 0 || scrolledInside(e.target as Element)) return;
      from = e.touches[0].clientY;
    },
    { passive: true }
  );
  document.addEventListener(
    "touchmove",
    (e) => {
      if (from === null) return;
      pulled = e.touches[0].clientY - from;
      if (pulled < 20 || window.scrollY > 0) return;
      if (!dot) {
        dot = document.createElement("div");
        dot.className = "pull-dot";
        dot.setAttribute("aria-hidden", "true");
        dot.textContent = "↻";
        document.body.appendChild(dot);
      }
      dot.style.transform = `translate(-50%, ${Math.min(pulled, PULL) / 2}px) rotate(${pulled * 3}deg)`;
      dot.classList.toggle("pull-dot--ready", pulled >= PULL);
    },
    { passive: true }
  );
  document.addEventListener("touchend", () => {
    if (from !== null && pulled >= PULL) {
      from = null;
      dot?.classList.add("animate-spin");
      void reload();
    } else clear();
  });
  document.addEventListener("touchcancel", clear);

  // iOS ignores the viewport setting for pinching.
  document.addEventListener("gesturestart", (e) => e.preventDefault());

  // A new version replaced the files this screen was about to load.
  window.addEventListener("vite:preloadError", () => void reload());
}
