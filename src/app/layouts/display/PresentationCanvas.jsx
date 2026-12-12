import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { usePresenterState } from "../../../shared/presenter";
import { TAMIL_FONT_TAIL } from "../../../shared/fonts";
import styles from "./PresentationCanvas.module.css";
import BibleIdleBook from "./BibleIdleBook";

const SIZE_MULTIPLIERS = { small: 0.75, medium: 0.9, large: 1, xlarge: 1.25 };
const MIN_FONT_PX = 20;
const TRANSITION_S = 0.5;
const SPEED_FACTORS = { slow: 1.5, normal: 1, fast: 0.6 };

export default function PresentationCanvas() {
  const state = usePresenterState();
  const slide = state?.slide;
  const s = state?.settings;
  const verseRef = useRef(null);
  const [outgoing, setOutgoing] = useState(null);
  // IPC broadcasts clone state, so `slide` is a new object every update.
  // Key transitions on __seq (stamped per setSlide) so browse/settings
  // broadcasts don't replay the animation.
  const slideKey = slide
    ? slide.__seq != null
      ? `#${slide.__seq}`
      : JSON.stringify(slide)
    : "idle";
  const prevKey = useRef(slideKey);
  const prevSlide = useRef(slide);
  const timerRef = useRef(null);
  const bookTimerRef = useRef(null);
  const [bookExit, setBookExit] = useState(false);

  const speedFactor = SPEED_FACTORS[s?.animationSpeed] ?? 1;
  const transitionMs = Math.round(TRANSITION_S * 1000 * speedFactor);
  // "background" idle = plain bg color/image (black by default) until the
  // first slide; "book" = animated idle book page.
  const idleBook = s?.idleScreen === "book" && s?.animations !== false;

  const canvasStyle = s
    ? {
        "--fp-trans": `${TRANSITION_S * speedFactor}s`,
        "--fp-font": `${s.fontFamily},${TAMIL_FONT_TAIL}`,
        "--fp-refsize": "clamp(1.5rem,3vw,3rem)",
        "--fp-weight": s.fontWeight,
        "--fp-color": s.textColor,
        "--fp-refcolor": s.refColor,
        background:
          s.bgType === "image" && s.bgImage
            ? `#000 url(${s.bgImage}) center/cover no-repeat`
            : s.bgColor,
      }
    : undefined;

  // Keep the previous slide mounted while it recedes into the background.
  // Layout effect so bookExit/slideIn are applied before the next paint.
  useLayoutEffect(() => {
    if (prevKey.current === slideKey) {
      prevSlide.current = slide;
      return;
    }
    const old = prevSlide.current;
    prevSlide.current = slide;
    prevKey.current = slideKey;
    clearTimeout(timerRef.current);
    clearTimeout(bookTimerRef.current);
    const animating = s?.animations !== false;
    const fromIdle = animating && idleBook && !old && !!slide;
    setOutgoing(old && animating ? old : null);
    setBookExit(fromIdle);
    if (old && animating) {
      timerRef.current = setTimeout(() => setOutgoing(null), transitionMs);
    }
    if (fromIdle) {
      bookTimerRef.current = setTimeout(() => setBookExit(false), transitionMs);
    }
    return () => {
      clearTimeout(timerRef.current);
      clearTimeout(bookTimerRef.current);
    };
  }, [slideKey, slide, s?.animations, idleBook, transitionMs]);

  useEffect(
    () => () => {
      clearTimeout(timerRef.current);
      clearTimeout(bookTimerRef.current);
    },
    []
  );

  /**
   * Auto-fit: base size comes from the viewport (bigger screen -> bigger text),
   * then shrink until the verse fits, or grow short verses up to 1.6x base.
   */
  const fitVerse = useCallback(() => {
    const el = verseRef.current;
    if (!el || slide?.type !== "verse") return;

    const mult = SIZE_MULTIPLIERS[s?.fontSize] ?? 1;
    const base = Math.min(window.innerWidth * 0.05, window.innerHeight * 0.12) * mult;
    const max = base * 1.6;
    const capPx = window.innerHeight * 0.6; // matches .verseText max-height: 60vh
    const fits = () => {
      const widthOk = el.scrollWidth <= el.clientWidth + 8;
      // clientHeight (not getBoundingClientRect) — layout box is unaffected by
      // the slide-in translateZ/scale transform during the transition
      if (el.clientHeight < capPx - 1) return widthOk;
      return widthOk && el.scrollHeight <= capPx + 8;
    };

    let size = base;
    el.style.fontSize = `${size}px`;

    let guard = 0;
    while (!fits() && size > MIN_FONT_PX && guard++ < 60) {
      size *= 0.94;
      el.style.fontSize = `${size}px`;
    }
    guard = 0;
    while (fits() && size < max && guard++ < 40) {
      const next = size * 1.06;
      el.style.fontSize = `${next}px`;
      if (!fits()) {
        el.style.fontSize = `${size}px`;
        break;
      }
      size = next;
    }
  }, [slide, s?.fontSize]);

  useLayoutEffect(() => {
    fitVerse();
    window.addEventListener("resize", fitVerse);
    // Re-fit once webfonts finish loading (metrics change)
    document.fonts?.ready.then(fitVerse).catch(() => {});
    return () => window.removeEventListener("resize", fitVerse);
  }, [fitVerse, slide, s?.fontFamily, s?.fontWeight]);

  const renderSlide = (sl, isActive) => {
    if (sl.type === "verse") {
      return (
        <>
          <div className={styles.reference}>{sl.reference}</div>
          <div ref={isActive ? verseRef : null} className={styles.verseText}>{sl.text}</div>
          <div className={styles.translation}>{sl.translationName}</div>
        </>
      );
    }
    if (sl.type === "text") {
      return (
        <>
          {sl.title && <div className={styles.reference}>{sl.title}</div>}
          <div className={styles.textSlide}>
            {(sl.lines || []).map((line, i) => (
              <div key={i} className={styles.textLine}>
                {line}
              </div>
            ))}
          </div>
        </>
      );
    }
    return null;
  };

  return (
    <div className={styles.canvas} style={canvasStyle}>
      {!slide && idleBook && (
        <div className={styles.bookIdle}>
          <BibleIdleBook browse={state?.browse} />
        </div>
      )}

      {outgoing && (
        <div className={`${styles.slideLayer} ${styles.slideOut}`}>
          {renderSlide(outgoing, false)}
        </div>
      )}

      {slide && (
        <div
          className={`${styles.slideLayer}${outgoing || bookExit ? ` ${styles.slideIn}` : ""}`}
        >
          {renderSlide(slide, true)}
        </div>
      )}

      {/* Idle book flies forward and covers the screen as the slide arrives */}
      {bookExit && (
        <div className={styles.bookExit}>
          <BibleIdleBook browse={state?.browse} />
        </div>
      )}
    </div>
  );
}
