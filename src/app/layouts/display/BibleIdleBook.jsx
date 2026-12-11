import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { usePresenterState } from "../../../shared/presenter";
import styles from "./BibleIdleBook.module.css";

const LEAF_COUNT = 4;
const BASE_FLIP_S = 1.6;
const BASE_STAGGER_S = 0.09;
const SPEED_FACTORS = { slow: 1.5, normal: 1, fast: 0.6 };
const VERSES_PER_FACE = 3;
const TEXT_PREVIEW = 120;

function BookHeader({ children }) {
  const ref = useRef(null);

  // Auto-fit: scale the title to the page width — big for short names,
  // shrunk for long ones like "வெளிப்படுத்தின விசேஷம் 22"
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => {
      const max = el.clientWidth / 3.6;
      const min = 9;
      let size = max;
      el.style.fontSize = `${size}px`;
      let guard = 0;
      while (el.scrollWidth > el.clientWidth + 2 && size > min && guard++ < 60) {
        size *= 0.94;
        el.style.fontSize = `${size}px`;
      }
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [children]);

  return <div ref={ref} className={styles.faceHeader}>{children}</div>;
}

function PageTextFace({ text, header }) {
  const ref = useRef(null);

  // Auto-fit: start large (good for a sentence) and shrink until the text
  // fits the page — long paragraphs end up small, short lines stay big.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => {
      const max = el.clientWidth / 5.5;
      const min = 7;
      let size = max;
      el.style.fontSize = `${size}px`;
      let guard = 0;
      while (el.scrollHeight > el.clientHeight + 2 && size > min && guard++ < 60) {
        size *= 0.92;
        el.style.fontSize = `${size}px`;
      }
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [text]);

  return (
    <div ref={ref} className={`${styles.leafFace} ${styles.leafFaceCenter}`}>
      <BookHeader>{header}</BookHeader>
      {text.split("\n").filter(Boolean).map((line, i) => (
        <p key={i} className={styles.leafLine}>{line}</p>
      ))}
    </div>
  );
}

function LeafFace({ items, header, image, text }) {
  if (image) {
    return (
      <div
        className={styles.leafFace}
        style={{
          background: `#f8f4e6 url(${image}) center / contain no-repeat`,
        }}
      />
    );
  }
  if (text) {
    return <PageTextFace text={text} header={header} />;
  }
  return (
    <div className={styles.leafFace}>
      <BookHeader>{header}</BookHeader>
      {items.map((v, i) => (
        <p key={i} className={styles.leafLine}>
          <sup className={styles.verseNum}>{v.verse}</sup>{" "}
          {v.text.length > TEXT_PREVIEW ? `${v.text.slice(0, TEXT_PREVIEW)}…` : v.text}
        </p>
      ))}
    </div>
  );
}

export default function BibleIdleBook({ browse }) {
  const state = usePresenterState();
  const pageImage = state?.settings?.pageImage || null;
  const pageText = state?.settings?.pageText?.trim() || null;
  const speedFactor = SPEED_FACTORS[state?.settings?.animationSpeed] ?? 1;
  const [fallbackVerses, setFallbackVerses] = useState(null);

  // Browse context verses win; fall back to local Tamil John 3 until a chapter loads
  const verses = browse?.verses?.length ? browse.verses : fallbackVerses;

  useEffect(() => {
    if (browse?.verses?.length || fallbackVerses || pageImage || pageText) return;
    let live = true;
    fetch(`${import.meta.env.BASE_URL}bible/ta_bsi_ov/JHN.json`)
      .then((r) => r.json())
      .then((book) => {
        if (!live) return;
        const ch = book.chapters[2] || [];
        setFallbackVerses(ch.map((text, i) => ({ verse: i + 1, text })));
      })
      .catch(() => {});
    return () => { live = false; };
  }, [browse?.verses, fallbackVerses, pageImage, pageText]);

  const bookName = browse?.bookName || "யோவான்";
  const chapter = browse?.chapter || 3;
  const header = `${bookName} ${chapter}`;

  // 2 faces per leaf, verses cycled so every page has real text
  const groups = useMemo(() => {
    if (!verses?.length) return [];
    const g = [];
    for (let f = 0; f < LEAF_COUNT * 2; f++) {
      const items = [];
      for (let k = 0; k < VERSES_PER_FACE; k++) {
        items.push(verses[(f * VERSES_PER_FACE + k) % verses.length]);
      }
      g.push(items);
    }
    return g;
  }, [verses]);

  return (
    <div className={styles.scene}>
      <div className={styles.bookShadow} />
      <div
        className={styles.book}
        style={{ "--leaf-dur": `${BASE_FLIP_S * speedFactor}s` }}
      >
        {/* Black cover boards — wider/taller than the page block */}
        <div className={styles.boardLeft} />
        <div className={styles.boardRight} />
        {/* Page block, inset so the cover overhangs on every side */}
        <div className={styles.pages}>
          {/* Extruded paper thickness on fore-edge and bottom */}
          <div className={styles.edgeRight} />
          <div className={styles.edgeBottom} />
          {/* Leaves: one-shot load flip — 4 pages over, then back */}
          {Array.from({ length: LEAF_COUNT }).map((_, i) => (
            <div
              key={i}
              className={styles.leaf}
              style={{
                "--d": `${i * BASE_STAGGER_S * speedFactor}s`,
                "--zr": LEAF_COUNT - i,
              }}
            >
              <div className={styles.faceFront}>
                <LeafFace items={groups[2 * i] || []} header={header} image={pageImage} text={pageText} />
              </div>
              <div className={styles.faceBack}>
                <LeafFace items={groups[2 * i + 1] || []} header={header} image={pageImage} text={pageText} />
              </div>
            </div>
          ))}
        </div>
        {/* Spine crease */}
        <div className={styles.spine} />
      </div>
    </div>
  );
}
