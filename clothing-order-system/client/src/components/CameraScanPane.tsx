import { useCallback, useEffect, useRef, useState } from "react";
import { Html5QrcodeSupportedFormats } from "html5-qrcode/es2015/core";
import { ZXingHtml5QrcodeDecoder } from "html5-qrcode/es2015/zxing-html5-qrcode-decoder";
import { createScannerLifecycle, shouldAcceptScan, stopMediaTracks } from "@/lib/scanCamera";
import { Button } from "./ui/Button";
import clsx from "clsx";

/*
 * We run the camera ourselves and read the picture at its full resolution.
 * (Reading it at the size it is shown on screen leaves too few pixels per bar
 * on a phone.) Uses the phone's own barcode reader where it has one.
 */

type Read = (canvas: HTMLCanvasElement, cut: number) => Promise<string | null>;

async function createReader(): Promise<Read> {
  const Native = (window as unknown as { BarcodeDetector?: any }).BarcodeDetector;
  if (Native) {
    try {
      const supported: string[] = await Native.getSupportedFormats();
      if (supported.includes("code_128")) {
        const detector = new Native({ formats: ["code_128", "qr_code"].filter((f) => supported.includes(f)) });
        return async (canvas) => (await detector.detect(canvas))[0]?.rawValue || null;
      }
    } catch {
      /* fall back to the bundled reader */
    }
  }
  const zxing = new (ZXingHtml5QrcodeDecoder as any)(
    [Html5QrcodeSupportedFormats.CODE_128, Html5QrcodeSupportedFormats.QR_CODE],
    false,
    { log() {}, warn() {}, logError() {} }
  );
  return async (canvas, cut) => {
    if (cut) blackAndWhite(canvas, cut);
    try {
      return zxing.decode(canvas).text || null;
    } catch {
      return null; // nothing in this frame
    }
  };
}

/**
 * Make the frame pure black and white. `cut` is where the line falls between
 * the darkest and lightest ink: a low cut keeps the table or cloth around a
 * label from being read as part of the barcode.
 */
function blackAndWhite(canvas: HTMLCanvasElement, cut: number) {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return;
  const frame = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const px = frame.data;
  const light = (i: number) => (px[i] * 299 + px[i + 1] * 587 + px[i + 2] * 114) / 1000;
  let min = 255;
  let max = 0;
  const middle = (canvas.height >> 1) * canvas.width * 4;
  for (let i = middle; i < middle + canvas.width * 4; i += 4) {
    const v = light(i);
    if (v < min) min = v;
    if (v > max) max = v;
  }
  const line = min + (max - min) * cut;
  const { width, height } = canvas;
  // No bar is this wide: a longer dark stretch is the cloth or table around it.
  const widest = width * 0.06;
  for (let y = 0; y < height; y++) {
    let from = 0;
    let wasDark = false;
    for (let x = 0; x <= width; x++) {
      const i = (y * width + x) * 4;
      const dark = x < width && light(i) < line;
      if (x < width) px[i] = px[i + 1] = px[i + 2] = dark ? 0 : 255;
      if (dark === wasDark) continue;
      if (wasDark && (from === 0 || x === width || x - from > widest)) {
        for (let k = (y * width + from) * 4; k < i; k += 4) px[k] = px[k + 1] = px[k + 2] = 255;
      }
      from = x;
      wasDark = dark;
    }
  }
  ctx.putImageData(frame, 0, 0);
}

/** Draw the part of the video that is on screen; `band` keeps only its middle. */
function grab(video: HTMLVideoElement, canvas: HTMLCanvasElement, band: number, turned: boolean) {
  const { videoWidth: vw, videoHeight: vh, clientWidth: cw, clientHeight: ch } = video;
  if (!vw || !vh || !cw || !ch) return false;
  // object-fit: cover shows only the centre of the camera picture.
  const scale = Math.max(cw / vw, ch / vh);
  const w = Math.min(vw, cw / scale);
  const h = Math.min(vh, ch / scale) * band;
  const k = Math.min(1, 1280 / Math.max(w, h));
  const outW = Math.round(w * k);
  const outH = Math.round(h * k);
  canvas.width = turned ? outH : outW;
  canvas.height = turned ? outW : outH;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return false;
  if (turned) {
    ctx.translate(outH, 0);
    ctx.rotate(Math.PI / 2);
  }
  ctx.drawImage(video, (vw - w) / 2, (vh - h) / 2, w, h, 0, 0, outW, outH);
  return true;
}

/** [share of the picture's height, black-and-white cut (0 = as seen), sideways] */
const PASSES: Array<[number, number, boolean]> = [
  [0.5, 0, false],
  [0.5, 0.35, false],
  [1, 0, false],
  [0.3, 0.55, false],
  [0.5, 0.35, false],
  [1, 0.4, true]
];

export function CameraScanPane({ onDecoded, compact }: { onDecoded: (code: string) => void; compact?: boolean }) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const lifeRef = useRef(createScannerLifecycle());
  const lastScanRef = useRef<{ code: string; at: number } | null>(null);
  const onDecodedRef = useRef(onDecoded);
  onDecodedRef.current = onDecoded;
  const pausedByHideRef = useRef(false);

  const [state, setState] = useState<"starting" | "on" | "off" | "failed">("starting");
  const [flash, setFlash] = useState(false);
  const [torch, setTorch] = useState<boolean | null>(null);
  const [zoom, setZoom] = useState<number | null>(null);

  const release = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    stopMediaTracks(video.srcObject as MediaStream | null);
    video.srcObject = null;
  }, []);

  const stopCamera = useCallback(() => {
    lifeRef.current.invalidate();
    release();
    if (lifeRef.current.isMounted()) setState("off");
  }, [release]);

  const startCamera = useCallback(async () => {
    // Hold on to this mount's lifecycle: a newer one counts from the start again.
    const life = lifeRef.current;
    const token = life.beginStart();
    const current = () => life.isCurrent(token);
    setState("starting");
    let stream: MediaStream | null = null;
    try {
      const size = { width: { ideal: 1920 }, height: { ideal: 1080 } };
      stream = await navigator.mediaDevices
        .getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" }, ...size } })
        .catch(() => navigator.mediaDevices.getUserMedia({ audio: false, video: true }));
      const video = videoRef.current;
      if (!video || !current()) return void stopMediaTracks(stream);
      video.srcObject = stream;
      await video.play();
      const track = stream.getVideoTracks()[0];
      const caps = (track.getCapabilities?.() || {}) as { torch?: boolean; zoom?: { max: number }; focusMode?: string[] };
      if (caps.focusMode?.includes("continuous")) {
        void track.applyConstraints({ advanced: [{ focusMode: "continuous" } as any] }).catch(() => {});
      }
      setTorch(caps.torch ? false : null);
      setZoom(caps.zoom && caps.zoom.max >= 2 ? 1 : null);
      const read = await createReader();
      if (!current()) return;
      setState("on");

      const canvas = document.createElement("canvas");
      let turn = 0;
      const tick = async () => {
        if (!current()) return;
        // Take turns: the middle strip as seen and in black and white, the
        // whole picture, and sideways.
        const [band, cut, turned] = PASSES[turn++ % PASSES.length];
        const ok = grab(video, canvas, band, turned);
        const decoded = ok ? await read(canvas, cut).catch(() => null) : null;
        if (!current()) return;
        const now = Date.now();
        if (decoded && shouldAcceptScan(lastScanRef.current, decoded, now)) {
          lastScanRef.current = { code: decoded, at: now };
          try {
            navigator.vibrate?.(60);
          } catch {
            /* unsupported */
          }
          setFlash(true);
          window.setTimeout(() => setFlash(false), 900);
          onDecodedRef.current(decoded);
        }
        window.setTimeout(tick, 60);
      };
      void tick();
    } catch (error) {
      console.warn("[scanner] camera did not start", error);
      stopMediaTracks(stream);
      if (!current()) return;
      release();
      setState("failed");
    }
  }, [release]);

  useEffect(() => {
    const life = createScannerLifecycle();
    lifeRef.current = life;
    void startCamera();

    // Turn the camera off while the tab is hidden; back on when visible.
    const onVisibility = () => {
      if (document.hidden) {
        pausedByHideRef.current = Boolean(videoRef.current?.srcObject);
        if (pausedByHideRef.current) stopCamera();
      } else if (pausedByHideRef.current) {
        pausedByHideRef.current = false;
        void startCamera();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      life.unmount();
      release();
    };
  }, [startCamera, stopCamera, release]);

  const set = (constraint: Record<string, unknown>) =>
    (videoRef.current?.srcObject as MediaStream | null)
      ?.getVideoTracks()[0]
      ?.applyConstraints({ advanced: [constraint as any] })
      .catch(() => {});

  const on = state === "on";
  const tool = "min-h-11 rounded-full bg-black/60 px-4 text-sm font-semibold text-white";

  return (
    <section className="overflow-hidden rounded-control border border-line bg-ink">
      {/* Shorter once there is an answer, so both fit on a phone screen. */}
      <div className={clsx("relative max-h-[46vh] w-full overflow-hidden bg-black sm:aspect-[4/3] sm:max-h-[70vh]", compact ? "aspect-[2.3/1]" : "aspect-[4/3]")}>
        <video ref={videoRef} className="absolute inset-0 h-full w-full object-cover" playsInline muted autoPlay />
        {on && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center px-4">
            <div className={clsx("scan-guide relative aspect-[2.4/1] w-[88%] max-w-md", flash && "scan-guide--hit")}>
              <span className="scan-corner left-0 top-0 border-l-4 border-t-4" />
              <span className="scan-corner right-0 top-0 border-r-4 border-t-4" />
              <span className="scan-corner bottom-0 left-0 border-b-4 border-l-4" />
              <span className="scan-corner bottom-0 right-0 border-b-4 border-r-4" />
              {!flash && <span className="scan-line" />}
            </div>
          </div>
        )}
        {!on && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-sm text-white/85" aria-live="polite">
            {state === "starting" ? (
              <span className="h-8 w-8 animate-spin rounded-full border-2 border-white border-t-transparent" aria-label="Opening camera…" />
            ) : (
              <>
                {state === "failed" && <p>Camera unavailable</p>}
                <Button type="button" onClick={() => void startCamera()}>
                  {state === "failed" ? "Retry camera" : "Turn on"}
                </Button>
              </>
            )}
          </div>
        )}
        {on && (
          <div className="absolute inset-x-2 bottom-2 flex justify-between gap-2">
            <button type="button" className={tool} onClick={stopCamera}>
              Turn off
            </button>
            <div className="flex gap-2">
              {zoom !== null && (
                <button type="button" className={tool} onClick={() => { const next = zoom === 1 ? 2 : 1; setZoom(next); void set({ zoom: next }); }}>
                  {zoom === 1 ? "2×" : "1×"}
                </button>
              )}
              {torch !== null && (
                <button type="button" className={tool} aria-pressed={torch} onClick={() => { setTorch(!torch); void set({ torch: !torch }); }}>
                  Light
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
