import { useEffect, useState } from "react";
import { IconMax, IconMin, IconRestore, IconX } from "./icons";

const tip =
  "pointer-events-none absolute bottom-full left-1/2 z-50 -translate-x-1/2 mb-2 whitespace-nowrap rounded-lg border border-white/10 bg-[#0c1018]/95 px-2.5 py-1 text-[11px] font-bold text-white/90 opacity-0 shadow-xl transition-opacity duration-100 group-hover:opacity-100";

/** Кастомный заголовок окна (Electron, frame:false). Кнопки и тултипы — в стиле приложения. */
export default function Titlebar() {
  const [max, setMax] = useState(false);

  useEffect(() => {
    if (!window.volna) return;
    let alive = true;
    window.volna
      .isMaximized()
      .then((m) => alive && setMax(m))
      .catch(() => undefined);
    const off = window.volna.onWindowState((m) => setMax(m));
    return () => {
      alive = false;
      off();
    };
  }, []);

  const ctrl =
    "group relative flex h-9 w-12 items-center justify-center text-white/55 transition-colors hover:bg-white/[0.09] hover:text-white";
  const closeBtn =
    "group relative flex h-9 w-12 items-center justify-center text-white/55 transition-colors hover:bg-red-500 hover:text-white";

  return (
    <header className="bg-panel bd-line relative z-20 flex h-9 shrink-0 items-center border-b">
      <div className="drag-region absolute inset-0" />
      <div className="no-drag relative z-10 flex items-center gap-2 px-3">
        <span
          className="flex h-5 w-5 items-center justify-center rounded-md text-[11px] text-white"
          style={{
            background: "linear-gradient(135deg, var(--accent), color-mix(in srgb, var(--accent) 60%, #22d3ee))",
          }}
        >
          ♪
        </span>
        <span className="font-display text-[11px] font-bold tracking-[0.18em] text-white/60">ВОЛНА</span>
      </div>

      <div className="no-drag relative z-10 ml-auto flex h-full items-stretch">
        <button className={ctrl} onClick={() => window.volna?.windowControls("minimize")} aria-label="Свернуть">
          <IconMin className="h-4 w-4" />
          <span className={tip}>Свернуть</span>
        </button>
        <button className={ctrl} onClick={() => window.volna?.windowControls("maximize")} aria-label="Развернуть">
          {max ? <IconRestore className="h-3.5 w-3.5" /> : <IconMax className="h-3.5 w-3.5" />}
          <span className={tip}>{max ? "Восстановить" : "Развернуть"}</span>
        </button>
        <button className={closeBtn} onClick={() => window.volna?.windowControls("close")} aria-label="Закрыть">
          <IconX className="h-4 w-4" />
          <span className={`${tip} border-red-400/30 bg-red-500/90`}>Закрыть</span>
        </button>
      </div>
    </header>
  );
}
