import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import styles from "./ColorPicker.module.css";

const SWATCHES = [
  "#ffffff", "#000000", "#ef4444", "#f97316", "#f59e0b", "#22c55e",
  "#14b8a6", "#3b82f6", "#6366f1", "#a855f7", "#ec4899", "#fdf8ef",
];

const clamp = (n, min, max) => Math.max(min, Math.min(max, n));

function parseColor(value) {
  const s = String(value || "").trim().toLowerCase();
  let m = s.match(/^#([0-9a-f]{3,8})$/);
  if (m) {
    let h = m[1];
    if (h.length === 3 || h.length === 4) {
      h = h.split("").map((c) => c + c).join("");
    }
    if (h.length === 6 || h.length === 8) {
      return {
        r: parseInt(h.slice(0, 2), 16),
        g: parseInt(h.slice(2, 4), 16),
        b: parseInt(h.slice(4, 6), 16),
        a: h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1,
      };
    }
  }
  m = s.match(
    /^rgba?\(\s*([\d.]+)(%?)\s*[,\s]\s*([\d.]+)(%?)\s*[,\s]\s*([\d.]+)(%?)(?:\s*[,/]\s*([\d.]+)(%?))?\s*\)$/
  );
  if (m) {
    const chan = (v, pct) => (pct ? (Number(v) * 255) / 100 : Number(v));
    const alpha = m[7] === undefined ? 1 : m[8] ? Number(m[7]) / 100 : Number(m[7]);
    return {
      r: clamp(Math.round(chan(m[1], m[2])), 0, 255),
      g: clamp(Math.round(chan(m[3], m[4])), 0, 255),
      b: clamp(Math.round(chan(m[5], m[6])), 0, 255),
      a: clamp(Number.isFinite(alpha) ? alpha : 1, 0, 1),
    };
  }
  return { r: 0, g: 0, b: 0, a: 1 };
}

function rgbToHsv({ r, g, b }) {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  let h = 0;
  if (d) {
    if (max === rn) h = ((gn - bn) / d) % 6;
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h, s: max ? d / max : 0, v: max };
}

function hsvToRgb(h, s, v) {
  const c = v * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;
  let rp;
  let gp;
  let bp;
  if (h < 60) [rp, gp, bp] = [c, x, 0];
  else if (h < 120) [rp, gp, bp] = [x, c, 0];
  else if (h < 180) [rp, gp, bp] = [0, c, x];
  else if (h < 240) [rp, gp, bp] = [0, x, c];
  else if (h < 300) [rp, gp, bp] = [x, 0, c];
  else [rp, gp, bp] = [c, 0, x];
  return {
    r: Math.round((rp + m) * 255),
    g: Math.round((gp + m) * 255),
    b: Math.round((bp + m) * 255),
  };
}

const hexOf = ({ r, g, b }) =>
  "#" + [r, g, b].map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, "0")).join("");

const cssOf = ({ r, g, b, a }) =>
  a < 0.999 ? `rgba(${r}, ${g}, ${b}, ${Number(a.toFixed(2))})` : hexOf({ r, g, b });

function PickerBody({ initial, onChange }) {
  const parsed = parseColor(initial);
  const hsv0 = rgbToHsv(parsed);
  const [hsva, setHsva] = useState({ ...hsv0, a: parsed.a });
  const [hexText, setHexText] = useState(hexOf(parsed));
  const svRef = useRef(null);
  const draggingRef = useRef(false);

  const rgbNow = hsvToRgb(hsva.h, hsva.s, hsva.v);
  const rgbCss = `rgb(${rgbNow.r}, ${rgbNow.g}, ${rgbNow.b})`;

  const commit = (next) => {
    setHsva(next);
    const rgb = hsvToRgb(next.h, next.s, next.v);
    setHexText(hexOf(rgb));
    onChange(cssOf({ ...rgb, a: next.a }));
  };

  const patch = (p) => commit({ ...hsva, ...p });

  const fromPoint = (e) => {
    const rect = svRef.current?.getBoundingClientRect();
    if (!rect) return;
    const x = clamp((e.clientX - rect.left) / rect.width, 0, 1);
    const y = clamp((e.clientY - rect.top) / rect.height, 0, 1);
    patch({ s: x, v: 1 - y });
  };

  const onHexInput = (raw) => {
    setHexText(raw);
    const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(raw.trim());
    if (!m) return;
    let h = m[1];
    if (h.length === 3) h = h.split("").map((c) => c + c).join("");
    const rgb = {
      r: parseInt(h.slice(0, 2), 16),
      g: parseInt(h.slice(2, 4), 16),
      b: parseInt(h.slice(4, 6), 16),
    };
    const hsv = rgbToHsv(rgb);
    const next = { ...hsva, ...hsv };
    setHsva(next);
    onChange(cssOf({ ...rgb, a: next.a }));
  };

  return (
    <>
      <div
        ref={svRef}
        className={styles.sv}
        style={{
          background: `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, hsl(${hsva.h} 100% 50%))`,
        }}
        onPointerDown={(e) => {
          draggingRef.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          fromPoint(e);
        }}
        onPointerMove={(e) => {
          if (draggingRef.current) fromPoint(e);
        }}
        onPointerUp={() => {
          draggingRef.current = false;
        }}
        onPointerCancel={() => {
          draggingRef.current = false;
        }}
      >
        <span
          className={styles.svKnob}
          style={{ left: `${hsva.s * 100}%`, top: `${(1 - hsva.v) * 100}%` }}
        />
      </div>

      <label className={styles.sliderRow}>
        <span>Hue</span>
        <input
          className={styles.range}
          type="range"
          min="0"
          max="360"
          step="1"
          value={Math.round(hsva.h)}
          onChange={(e) => patch({ h: Number(e.target.value) })}
          style={{
            background:
              "linear-gradient(to right, #ff0000, #ffff00, #00ff00, #00ffff, #0000ff, #ff00ff, #ff0000)",
          }}
        />
      </label>

      <label className={styles.sliderRow}>
        <span>Alpha</span>
        <input
          className={styles.range}
          type="range"
          min="0"
          max="1"
          step="0.01"
          value={hsva.a}
          onChange={(e) => patch({ a: Number(e.target.value) })}
          style={{
            background: `linear-gradient(to right, rgba(${rgbNow.r}, ${rgbNow.g}, ${rgbNow.b}, 0), ${rgbCss})`,
          }}
        />
      </label>

      <div className={styles.bottomRow}>
        <span className={styles.preview}>
          <span className={styles.previewFill} style={{ background: cssOf({ ...rgbNow, a: hsva.a }) }} />
        </span>
        <input
          className={styles.hexInput}
          value={hexText}
          spellCheck={false}
          aria-label="Hex color"
          onChange={(e) => onHexInput(e.target.value)}
          onBlur={() => setHexText(hexOf(rgbNow))}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
          }}
        />
      </div>

      <div className={styles.swatches}>
        {SWATCHES.map((c) => (
          <button
            key={c}
            type="button"
            className={styles.swatchBtn}
            style={{ background: c }}
            title={c}
            aria-label={`Use color ${c}`}
            onClick={() => {
              const rgb = parseColor(c);
              const hsv = rgbToHsv(rgb);
              commit({ ...hsv, a: 1 });
            }}
          />
        ))}
      </div>
    </>
  );
}

/**
 * In-app color picker. Triggered by a compact swatch button; the editor is
 * portaled to document.body with fixed positioning and the app's highest
 * z-index so it never clips behind panels, monitors, or overflow containers.
 */
export default function ColorPicker({ value, onChange, title, className = "", disabled = false }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({ left: 0, top: 0 });
  const anchorRef = useRef(null);
  const popRef = useRef(null);
  const parsed = parseColor(value);
  const css = cssOf(parsed);

  const position = () => {
    const anchor = anchorRef.current;
    if (!anchor) return;
    const r = anchor.getBoundingClientRect();
    const w = popRef.current?.offsetWidth || 248;
    const h = popRef.current?.offsetHeight || 310;
    const pad = 8;
    const left = clamp(r.left + r.width / 2 - w / 2, pad, window.innerWidth - w - pad);
    let top = r.bottom + pad;
    if (top + h > window.innerHeight - pad) {
      top = r.top - h - pad;
      if (top < pad) top = clamp(window.innerHeight - h - pad, pad, Math.max(pad, r.top));
    }
    setPos({ left, top });
  };

  useLayoutEffect(() => {
    if (!open) return;
    position();
    // Re-measure once the popover has its real height.
    const id = requestAnimationFrame(position);
    return () => cancelAnimationFrame(id);
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => {
      if (anchorRef.current?.contains(e.target)) return;
      if (popRef.current?.contains(e.target)) return;
      setOpen(false);
    };
    const onKey = (e) => {
      if (e.key === "Escape") {
        setOpen(false);
        anchorRef.current?.focus();
      }
    };
    const onResize = () => position();
    const onScroll = () => position();
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", onResize);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [open]);

  return (
    <>
      <button
        ref={anchorRef}
        type="button"
        className={`${styles.trigger} ${className}`}
        title={title || "Pick color"}
        aria-label={title || "Pick color"}
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
      >
        <span className={styles.checker}>
          <span className={styles.swatch} style={{ background: css }} />
        </span>
      </button>
      {open &&
        createPortal(
          <div
            ref={popRef}
            className={styles.popover}
            style={{ left: pos.left, top: pos.top }}
            role="dialog"
            aria-label={title || "Color picker"}
          >
            <PickerBody initial={value} onChange={onChange} />
          </div>,
          document.body
        )}
    </>
  );
}
