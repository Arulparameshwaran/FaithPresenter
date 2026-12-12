import { useEffect, useRef } from "react";
import { getAnalyser, audioState, ensureAudio } from "./audioBus";
import styles from "./MediaLayout.module.css";

const BAR_COUNT = 48;

/**
 * Frequency visualizer fed by a program bus analyser.
 * scope: "live" | "preview" — which composition's mix to display.
 * vertical: slim side strip — spectrum runs bottom-to-top.
 */
export default function Visualizer({ scope = "live", vertical = false, label }) {
  const canvasRef = useRef(null);
  const stateRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx2d = canvas.getContext("2d");
    let raf;
    const data = new Uint8Array(128);

    const paint = (x, y, w, h) => {
      // Gradient along the bar's own height (bottom -> top). Never use
      // identical endpoints — a zero-length gradient paints nothing.
      const grad = ctx2d.createLinearGradient(x, y + h, x, y);
      grad.addColorStop(0, "#3b82f6");
      grad.addColorStop(1, "#22d3ee");
      ctx2d.fillStyle = grad;
      ctx2d.fillRect(x, y, w, h);
    };

    const draw = () => {
      raf = requestAnimationFrame(draw);
      const dpr = window.devicePixelRatio || 1;
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
        canvas.width = w * dpr;
        canvas.height = h * dpr;
      }
      ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx2d.clearRect(0, 0, w, h);

      const analyser = getAnalyser(scope);
      const live = analyser && audioState() === "running";
      stateRef.current = live ? "running" : audioState();

      if (!live) {
        ctx2d.fillStyle = "#666";
        ctx2d.font = "10px sans-serif";
        ctx2d.textAlign = "center";
        if (vertical) {
          ctx2d.save();
          ctx2d.translate(w / 2, h / 2);
          ctx2d.rotate(-Math.PI / 2);
          ctx2d.fillText(
            stateRef.current === "none" ? "audio on first click" : "audio suspended",
            0,
            4
          );
          ctx2d.restore();
        } else {
          ctx2d.fillText(
            stateRef.current === "none" ? "Audio starts on first click" : "Audio suspended",
            w / 2,
            h / 2 + 4
          );
        }
        return;
      }

      analyser.getByteFrequencyData(data);
      const usable = data.length - 8; // skip DC/rumble bins

      if (vertical) {
        // Slim strip: frequency bins stacked along the height, width = magnitude
        const SLICES = 36;
        const sliceH = h / SLICES;
        for (let i = 0; i < SLICES; i++) {
          const bin = Math.floor((i / SLICES) * usable * 0.7) + 1;
          const v = data[bin] / 255;
          const bw = Math.max(2, v * w);
          paint(0, h - (i + 1) * sliceH + 1, bw, sliceH - 2);
        }
      } else {
        const barW = w / BAR_COUNT;
        for (let i = 0; i < BAR_COUNT; i++) {
          const bin = Math.floor((i / BAR_COUNT) * usable * 0.7) + 1;
          const v = data[bin] / 255;
          const bh = Math.max(2, v * h);
          paint(i * barW + 1, h - bh, barW - 2, bh);
        }
      }
    };
    draw();
    const unlock = () => ensureAudio();
    window.addEventListener("pointerdown", unlock);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("pointerdown", unlock);
    };
  }, [scope, vertical]);

  return (
    <div className={`${styles.vizStrip} ${vertical ? styles.vizStripV : ""}`}>
      {label && <div className={styles.vizLabel}>{label}</div>}
      <canvas ref={canvasRef} className={styles.vizCanvas} />
    </div>
  );
}
