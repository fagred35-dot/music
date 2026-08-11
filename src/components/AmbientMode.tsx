import { useEffect, useRef } from "react";
import { engine } from "../engine/AudioEngine";
import type { Track } from "../types";
import TrackCover from "./TrackCover";
import { IconX } from "./icons";

export type AmbientStyle = "left" | "right" | "both" | "circle";

interface Props {
  track: Track;
  accent: string;
  playing: boolean;
  style: AmbientStyle;
  onStyle: (s: AmbientStyle) => void;
  onClose: () => void;
}

const STYLES: Array<{ id: AmbientStyle; label: string }> = [
  { id: "left", label: "Слева" },
  { id: "right", label: "Справа" },
  { id: "both", label: "Обе стороны" },
  { id: "circle", label: "Круг" },
];

/**
 * Фоновый режим: обложка трека на весь экран + аудиовизуализация.
 * Стили: слева / справа / с обеих сторон / круговая. Рисует только пока открыт.
 */
export default function AmbientMode({ track, accent, playing, style, onStyle, onClose }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const playingRef = useRef(playing);
  playingRef.current = playing;
  const styleRef = useRef(style);
  styleRef.current = style;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const g = canvas.getContext("2d");
    if (!g) return;
    let raf = 0;
    let alive = true;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const resize = () => {
      canvas.width = Math.max(1, window.innerWidth * dpr);
      canvas.height = Math.max(1, window.innerHeight * dpr);
    };
    resize();
    window.addEventListener("resize", resize);

    const N = 72;
    const draw = () => {
      if (!alive) return;
      raf = requestAnimationFrame(draw);
      const w = canvas.width;
      const h = canvas.height;
      g.clearRect(0, 0, w, h);
      if (!playingRef.current) return;
      const a = engine.getAnalyser();
      const data = engine.getFreq();
      if (!a || !data) return;
      a.getByteFrequencyData(data);
      const step = Math.max(1, Math.floor(data.length / N));
      const vals: number[] = [];
      for (let i = 0; i < N; i++) {
        let v = 0;
        for (let j = 0; j < step; j++) v += data[i * step + j];
        vals.push(v / (step * 255));
      }

      const s = styleRef.current;
      const bandW = (w * 0.4) / N;

      const drawBars = (side: "left" | "right") => {
        for (let i = 0; i < N; i++) {
          const bh = Math.max(2, vals[i] * h * 0.55);
          const x = side === "left" ? i * bandW : w - (N - i) * bandW;
          g.globalAlpha = 0.25 + vals[i] * 0.75;
          g.fillStyle = accent;
          g.fillRect(x, h - bh, Math.max(2, bandW * 0.55), bh);
        }
      };

      if (s === "left" || s === "both") drawBars("left");
      if (s === "right" || s === "both") drawBars("right");

      if (s === "circle") {
        const cx = w / 2;
        const cy = h / 2;
        const base = Math.min(w, h) * 0.22;
        g.lineCap = "round";
        for (let i = 0; i < N; i++) {
          const ang = (i / N) * Math.PI * 2 - Math.PI / 2;
          const len = Math.max(2, vals[i] * Math.min(w, h) * 0.16);
          g.globalAlpha = 0.3 + vals[i] * 0.7;
          g.strokeStyle = accent;
          g.lineWidth = Math.max(2, bandW * 0.45);
          g.beginPath();
          g.moveTo(cx + Math.cos(ang) * base, cy + Math.sin(ang) * base);
          g.lineTo(cx + Math.cos(ang) * (base + len), cy + Math.sin(ang) * (base + len));
          g.stroke();
        }
      }
      g.globalAlpha = 1;
    };
    draw();
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
    };
  }, [accent]);

  return (
    <div className="anim-in fixed inset-0 z-[65] overflow-hidden bg-black">
      {/* фон: обложка трека размытая на весь экран */}
      <div className="absolute inset-0 scale-110 brightness-[0.35] blur-2xl saturate-[0.9]">
        <TrackCover track={track} className="h-full w-full text-6xl" />
      </div>
      <div
        className="pointer-events-none absolute inset-0"
        style={{ background: "radial-gradient(ellipse at center, transparent 25%, rgba(0,0,0,0.55) 100%)" }}
      />

      <canvas ref={ref} className="absolute inset-0 h-full w-full" />

      {/* выбор стиля */}
      <div className="absolute inset-x-0 top-4 z-10 flex items-center justify-center gap-1.5 px-4">
        {STYLES.map((s) => (
          <button
            key={s.id}
            onClick={() => onStyle(s.id)}
            className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition-all active:scale-95 ${
              style === s.id
                ? "bg-[var(--accent)] text-white shadow-[0_4px_16px_-4px_var(--accent)]"
                : "bg-black/40 text-white/55 backdrop-blur-md hover:bg-black/60 hover:text-white"
            }`}
          >
            {s.label}
          </button>
        ))}
      </div>

      {/* закрыть */}
      <button
        onClick={onClose}
        className="absolute right-4 top-4 z-10 rounded-xl bg-black/40 p-2.5 text-white/70 backdrop-blur-md transition-all hover:bg-black/60 hover:text-white active:scale-90"
        aria-label="Закрыть"
      >
        <IconX className="h-5 w-5" />
      </button>

      {/* трек */}
      <div className="pointer-events-none absolute inset-x-0 bottom-6 z-10 px-4 text-center">
        <div className="font-display truncate text-lg font-bold text-white/90">{track.title}</div>
        <div className="mt-0.5 truncate text-xs font-semibold text-white/50">
          {track.artist || "Неизвестный исполнитель"}
        </div>
      </div>
    </div>
  );
}
