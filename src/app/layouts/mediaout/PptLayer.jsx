import { useEffect, useRef, useState } from "react";
import { mediaUrl } from "../../../shared/media";
import { lookStyle } from "./lookUtils";
import styles from "./MediaStage.module.css";

/**
 * "PPT" shot — renders one slide of a .pptx/.pptm deck on the stage.
 *
 * The deck is fetched once per file path and parsed with @meshesha/pptxjs
 * (headless renderToHtml → per-slide HTML+SVG). Parsed decks are cached for
 * the window's lifetime, so flipping slides is instant. Slide navigation is
 * driven by shot.slideIndex from the control UI.
 */

// path -> Promise<RenderedPresentation>; failures evict so a retry works.
const deckCache = new Map();
const injectedCss = new Set();
let pptxjsPromise = null;

// Lazy: the pptx renderer is ~260 kB — only fetch it when a deck shows.
function pptxjs() {
  if (!pptxjsPromise) pptxjsPromise = import("@meshesha/pptxjs");
  return pptxjsPromise;
}

async function loadDeck(path) {
  if (!deckCache.has(path)) {
    const p = (async () => {
      const [pptx, res] = await Promise.all([pptxjs(), fetch(mediaUrl(path))]);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = await res.arrayBuffer();
      const pres = await pptx.renderToHtml(new Uint8Array(buf));
      injectCss(`${pptx.BASE_CSS}\n${pres.css}`);
      return pres;
    })();
    p.catch(() => deckCache.delete(path));
    deckCache.set(path, p);
  }
  return deckCache.get(path);
}

function injectCss(css) {
  if (!css || injectedCss.has(css)) return;
  injectedCss.add(css);
  const el = document.createElement("style");
  el.textContent = css;
  document.head.appendChild(el);
}

export default function PptLayer({ layer }) {
  const path = layer.media?.path;
  const [deck, setDeck] = useState(null); // { path, pres } | { path, error }
  const [box, setBox] = useState({ w: 0, h: 0 });
  const boxRef = useRef(null);

  useEffect(() => {
    if (!path) return;
    let dead = false;
    loadDeck(path)
      .then((pres) => {
        if (dead) return;
        setDeck({ path, pres });
      })
      .catch((e) => !dead && setDeck({ path, error: String(e?.message || e) }));
    return () => {
      dead = true;
    };
  }, [path]);

  // Deck state is keyed by path so a file swap never flashes the old deck.
  const current = deck?.path === path ? deck : null;

  // The box div only mounts once the deck has loaded (placeholders return
  // early), so re-run the observer when `current` flips non-null.
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() =>
      setBox({ w: el.clientWidth, h: el.clientHeight })
    );
    ro.observe(el);
    return () => ro.disconnect();
  }, [current]);

  const look = lookStyle(layer);

  if (!path) {
    return (
      <div className={styles.placeholder} style={look}>
        {"No presentation — pick a .pptx file in Shot properties"}
      </div>
    );
  }
  if (!current) {
    return (
      <div className={styles.placeholder} style={look}>
        {`Loading ${layer.media?.name || "presentation"}…`}
      </div>
    );
  }
  if (current.error) {
    return (
      <div className={styles.placeholder} style={look}>
        {`Presentation error: ${current.error}`}
      </div>
    );
  }

  const pres = current.pres;
  const count = pres.slides?.length || 0;
  const idx = Math.min(Math.max(layer.slideIndex || 0, 0), Math.max(0, count - 1));
  const slide = pres.slides?.[idx];
  if (!slide || slide.error) {
    return (
      <div className={styles.placeholder} style={look}>
        {slide?.error ? `Slide ${idx + 1}: ${slide.error.message || slide.error}` : "No slides"}
      </div>
    );
  }

  // Scale the fixed-size slide (pres.width × pres.height px) into the box.
  const sw = pres.width || 960;
  const sh = pres.height || 540;
  const fit = layer.fit === "contain" ? "contain" : layer.fit === "stretch" ? "stretch" : "cover";
  let scale = 1;
  if (box.w && box.h) {
    if (fit === "cover") scale = Math.max(box.w / sw, box.h / sh);
    else if (fit === "contain") scale = Math.min(box.w / sw, box.h / sh);
    else scale = 1; // stretch handled by explicit w/h below
  }
  const stretched = fit === "stretch" && box.w && box.h;

  return (
    <div
      ref={boxRef}
      className="pptxjs" // BASE_CSS scopes every slide rule under this ancestor
      style={{
        position: "absolute",
        inset: 0,
        overflow: "hidden",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        ...look,
      }}
    >
      <div
        style={{
          width: stretched ? box.w : sw,
          height: stretched ? box.h : sh,
          transform: stretched ? undefined : `scale(${scale})`,
          transformOrigin: "center",
          flex: "0 0 auto",
        }}
        dangerouslySetInnerHTML={{ __html: slide.html }}
      />
    </div>
  );
}
