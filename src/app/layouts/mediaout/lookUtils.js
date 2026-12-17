/**
 * Per-shot "look" style helpers shared by stage renderers (StageLayer media
 * visuals, CrowdLayer). Pure functions of the flat shot/layer object.
 */

/**
 * Per-shot color grade (OBS "Color Correction"-style) → CSS filter string.
 * Only non-default values are emitted so untouched shots render identically.
 */
export function lookFilter(layer) {
  const f = [];
  const b = layer.brightness ?? 1;
  const c = layer.contrast ?? 1;
  const s = layer.saturate ?? 1;
  const h = layer.hue ?? 0;
  const g = layer.grayscale ?? 0;
  const sep = layer.sepia ?? 0;
  const inv = layer.invert ?? 0;
  const blur = layer.blur ?? 0;
  if (blur > 0) f.push(`blur(${blur}px)`);
  if (b !== 1) f.push(`brightness(${b})`);
  if (c !== 1) f.push(`contrast(${c})`);
  if (s !== 1) f.push(`saturate(${s})`);
  if (h) f.push(`hue-rotate(${h}deg)`);
  if (g > 0) f.push(`grayscale(${g})`);
  if (sep > 0) f.push(`sepia(${sep})`);
  if (inv > 0) f.push(`invert(${inv})`);
  return f.length ? f.join(" ") : undefined;
}

/** Per-shot crop (Wirecast-style L/R/T/B %) → clip-path inset of the shot box. */
export function lookClip(layer) {
  const t = layer.cropTop ?? 0;
  const r = layer.cropRight ?? 0;
  const b = layer.cropBottom ?? 0;
  const l = layer.cropLeft ?? 0;
  if (!(t || r || b || l)) return undefined;
  return `inset(${t}% ${r}% ${b}% ${l}%)`;
}

/** Shared style for graded media visuals (image/video/camera). */
export function lookStyle(layer) {
  const tf = [];
  const r = layer.rotate ?? 0;
  if (r) tf.push(`rotate(${r}deg)`);
  const sx = layer.flipH ? -1 : 1;
  const sy = layer.flipV ? -1 : 1;
  if (sx !== 1 || sy !== 1 || r) tf.push(`scale(${sx}, ${sy})`);
  const filters = [lookFilter(layer)];
  if (layer.shadow) {
    filters.push(
      `drop-shadow(${layer.shadowDX ?? 0}px ${layer.shadowDY ?? 8}px ${layer.shadowBlur ?? 16}px ${layer.shadowColor || "rgba(0,0,0,0.6)"})`
    );
  }
  const bw = layer.borderWidth ?? 0;
  return {
    filter: filters.filter(Boolean).join(" ") || undefined,
    clipPath: lookClip(layer),
    background: layer.bgColor || undefined,
    transform: tf.length ? tf.join(" ") : undefined,
    borderRadius: layer.radius ? `${layer.radius}%` : undefined,
    // Inset shadow = cheap frame that respects corner radius and stays
    // inside the shot box (unlike outline, which overflow:hidden would clip).
    boxShadow: bw > 0 && layer.borderColor ? `inset 0 0 0 ${bw}px ${layer.borderColor}` : undefined,
  };
}

export function layerBox(layer, opacity) {
  // A shot may carry its own `geom` override; otherwise the layer track's
  // x/y/w/h applies (flatLayer merges shot fields over layer meta).
  const g = layer.geom || layer;
  return {
    position: "absolute",
    left: `${g.x ?? layer.x ?? 0}%`,
    top: `${g.y ?? layer.y ?? 0}%`,
    width: `${g.w ?? layer.w ?? 100}%`,
    height: `${g.h ?? layer.h ?? 100}%`,
    opacity: opacity ?? 1,
    overflow: "hidden",
  };
}
