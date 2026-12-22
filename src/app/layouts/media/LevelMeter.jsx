import { useEffect, useRef } from "react";
import { getAnalyser, getChannelAnalyser, audioState } from "./audioBus";
import styles from "./MediaLayout.module.css";

const FLOOR_DB = -60;
const CEIL_DB = 0;

function dbToLevel(db) {
  if (!Number.isFinite(db)) return 0;
  return Math.max(0, Math.min(1, (db - FLOOR_DB) / (CEIL_DB - FLOOR_DB)));
}

function segColor(frac) {
  return frac < 0.6 ? "#22c55e" : frac < 0.85 ? "#f59e0b" : "#ef4444";
}

/**
 * Segmented peak-hold level meter (dBFS). With `channelId` it meters one
 * per-source channel strip (Audio tab / Mixer); without it, the whole
 * composition scope (flanking PREVIEW/LIVE strips). Fills its container —
 * show the post-fader signal the same way a hardware mixer meter does.
 */
export default function LevelMeter({ scope = "localLive", channelId = null, label = "" }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const g = canvas.getContext("2d");
    let raf;
    let peak = 0;
    let peakT = 0;
    const buf = new Float32Array(2048);
    const byteBuf = new Uint8Array(2048);

    // Only the first analyser.fftSize samples are written — reading the
    // whole 2048 buffer would dilute the RMS with untouched zeros.
    const readLevel = (analyser) => {
      const n = analyser.fftSize || buf.length;
      if (typeof analyser.getFloatTimeDomainData === "function") {
        analyser.getFloatTimeDomainData(buf);
        let sum = 0;
        for (let i = 0; i < n; i++) sum += buf[i] * buf[i];
        const rms = Math.sqrt(sum / n);
        return rms > 0 ? 20 * Math.log10(rms) : -Infinity;
      }
      analyser.getByteTimeDomainData(byteBuf);
      let sum = 0;
      for (let i = 0; i < n; i++) {
        const v = (byteBuf[i] - 128) / 128;
        sum += v * v;
      }
      const rms = Math.sqrt(sum / n);
      return rms > 0 ? 20 * Math.log10(rms) : -Infinity;
    };

    const draw = (t) => {
      raf = requestAnimationFrame(draw);
      const dpr = window.devicePixelRatio || 1;
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
        canvas.width = w * dpr;
        canvas.height = h * dpr;
      }
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, w, h);

      const analyser = channelId
        ? getChannelAnalyser(scope, channelId)
        : getAnalyser(scope);
      const live = analyser && audioState() === "running";
      const db = live ? readLevel(analyser) : -Infinity;
      const lvl = dbToLevel(db);

      // Peak hold: latch the max, hold ~900ms, then decay ~12 dB/s.
      if (lvl >= peak) {
        peak = lvl;
        peakT = t;
      } else if (t - peakT > 900) {
        // ~12 dB/s falloff after the hold time
        peak = Math.max(lvl, peak - 0.2 * ((t - peakT - 900) / 1000));
      }

      // dB readout at the top
      g.font = "8px sans-serif";
      g.textAlign = "center";
      g.textBaseline = "top";
      g.fillStyle = Number.isFinite(db) ? "#9ca3af" : "#4b5563";
      g.fillText(Number.isFinite(db) ? `${Math.round(db)} dB` : "-∞ dB", w / 2, 4);

      // Segmented bar meter (PA-system style): stacked rectangles that light
      // up bottom -> top. Green low, amber upper-mid, red top.
      const barW = w - 8;
      const bx = 4;
      const trackY = 16;
      const trackH = h - trackY - 4;
      const SEG = 22;
      const gap = 2;
      const segH = Math.max(1, (trackH - gap * (SEG - 1)) / SEG);
      let peakSeg = -1;
      for (let i = 0; i < SEG; i++) {
        // i = 0 is the bottom segment
        const y = trackY + trackH - (i + 1) * segH - i * gap;
        const frac = i / SEG;
        const lit = lvl > frac;
        g.fillStyle = lit ? segColor(frac) : "rgba(255,255,255,0.07)";
        g.fillRect(bx, y, barW, segH);
        if (peak > frac && peak <= (i + 1) / SEG) peakSeg = i;
      }
      // Peak hold: outline the segment the peak sits in
      if (peakSeg >= 0) {
        const y = trackY + trackH - (peakSeg + 1) * segH - peakSeg * gap;
        g.strokeStyle = "#fff";
        g.lineWidth = 1;
        g.strokeRect(bx - 0.5, y - 0.5, barW + 1, segH + 1);
      }
    };
    draw(0);
    return () => cancelAnimationFrame(raf);
  }, [scope, channelId]);

  return (
    <div
      className={styles.meterWrap}
      title={
        label ||
        (channelId
          ? `${channelId} channel level (dBFS)`
          : `${scope} output level (dBFS)`)
      }
    >
      <canvas ref={canvasRef} className={styles.meterCanvas} />
    </div>
  );
}
