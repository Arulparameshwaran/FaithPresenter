import { useCallback, useEffect, useId, useRef, useState } from "react";
import { subscribeBeats } from "./beatBus";
import { lookStyle } from "./lookUtils";
import { mediaUrl } from "../../../shared/media";
import openImg from "../../../assets/hands/open.png";
import clapImg from "../../../assets/hands/clap.png";
import styles from "./MediaStage.module.css";

/**
 * "Crowd" shot — ONE pair of hands, centered on stage, clapping on the beat.
 *
 * Two poses are crossfaded on every beat: hands-raised (open) -> hands
 * clapping (together) -> back. Defaults are bundled Noto emoji PNGs; the
 * operator can replace either pose with their own transparent image (e.g. a
 * realistic photo) via the shot's "Open hands" / "Clap hands" pickers.
 *
 * Clap timing (shot.beatSync):
 *   "manual" — a self-running timer claps at a fixed rate (shot.clapsPerSec,
 *              default 2/sec) like a crowd keeping time. Works with no
 *              music playing at all.
 *   "auto"   — pulses on beat events detected from this composition's
 *              program audio (control window -> media:beats IPC -> all
 *              windows). Anything other than "auto" runs the fixed-rate
 *              timer, so shots saved with the old "bpm" value still work.
 *
 * autoBg (default on): while lyrics/text shots with real content are on air
 * in the same composition the hands dim into a backdrop; with an empty
 * screen they stay the hero.
 */

const STAGE_W = 1920;
const STAGE_H = 1080;
const HAND_SIZE = 560; // display size of the (square) hand-pair image
const HAND_Y = 580; // vertical center of the pair on the 1080 stage

export default function CrowdLayer({ layer, layers, comp }) {
  const rootRef = useRef(null);
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const [beatTick, setBeatTick] = useState(0);

  const beatSync = layer.beatSync ?? "manual";
  // clapsPerSec wins; fall back to legacy bpm field (bpm/60 = claps/sec).
  const clapsPerSec =
    layer.clapsPerSec ?? (layer.bpm ? layer.bpm / 60 : 2);
  const manual = beatSync !== "auto";
  // Clap animation ~45% of the interval between claps so the snap fills
  // the gap without overlapping; auto mode uses a fixed snappy 240ms.
  const clapMs = manual
    ? Math.max(90, Math.min(400, (1000 / Math.max(0.2, clapsPerSec)) * 0.45))
    : 240;

  const openSrc = layer.handsOpen?.path ? mediaUrl(layer.handsOpen.path) : openImg;
  const clapSrc = layer.handsClap?.path ? mediaUrl(layer.handsClap.path) : clapImg;

  // Auto-background: while lyrics/text shots are actually on air in this
  // composition, the hands dim into a backdrop so the words stay readable.
  // With nothing else on screen they stay the hero — the beat-synced clap.
  const lyricsOn = (layers || []).some((l) => {
    if (layer.autoBg === false) return false;
    if (l.type !== "text" || l.visible === false || l.previewOff) return false;
    if (l.mode === "lrc") return /^\s*\[\d{1,2}:\d{1,2}/m.test(l.lrc || "");
    return !!((l.text || "").trim() || (l.title || "").trim());
  });

  // ---- beat pulse: swap open -> clap -> open via WAAPI opacity ----------
  const pulse = useCallback(() => {
    const root = rootRef.current;
    if (!root) return;
    const open = root.querySelector("[data-hands-open]");
    const clap = root.querySelector("[data-hands-clap]");
    const pair = root.querySelector("[data-hands-pair]");
    const ms = clapMs;
    // Real crowds don't clap like a click track — ±25ms of human timing.
    const jitter = Math.random() * 50 - 25;
    const swap = [
      { opacity: 0 },
      { opacity: 1, offset: 0.12 },
      { opacity: 1, offset: 0.6 },
      { opacity: 0 },
    ];
    const back = [
      { opacity: 1 },
      { opacity: 0, offset: 0.12 },
      { opacity: 0, offset: 0.6 },
      { opacity: 1 },
    ];
    clap?.animate(swap, { duration: ms, delay: jitter, easing: "ease-in-out" });
    open?.animate(back, { duration: ms, delay: jitter, easing: "ease-in-out" });
    pair?.animate(
      [
        { transform: "scale(1)" },
        { transform: "scale(1.045)", offset: 0.3 },
        { transform: "scale(1)" },
      ],
      { duration: ms, delay: jitter, easing: "ease-out" }
    );
  }, [clapMs]);

  // Auto mode: beat events broadcast for THIS composition.
  useEffect(() => {
    if (beatSync !== "auto") return;
    return subscribeBeats((m) => {
      if (m.comp === comp && m.kind === "beat") setBeatTick((t) => t + 1);
    });
  }, [beatSync, comp]);

  useEffect(() => {
    if (beatTick) pulse();
  }, [beatTick, pulse]);

  // Manual mode: self-running clap timer — steady claps/sec like a crowd
  // keeping time, independent of any media clock or music.
  useEffect(() => {
    if (!manual) return;
    let timer = 0;
    const loop = () => {
      pulse();
      timer = setTimeout(loop, 1000 / Math.max(0.2, clapsPerSec));
    };
    timer = setTimeout(loop, 1000 / Math.max(0.2, clapsPerSec));
    return () => clearTimeout(timer);
  }, [manual, clapsPerSec, pulse]);

  const look = lookStyle(layer);
  const dimFilter = lyricsOn ? "saturate(0.55) brightness(0.85)" : null;
  const dimOpacity = lyricsOn ? 0.45 : 1;

  return (
    <svg
      ref={rootRef}
      viewBox={`0 0 ${STAGE_W} ${STAGE_H}`}
      preserveAspectRatio="xMidYMid slice"
      style={{
        width: "100%",
        height: "100%",
        display: "block",
        opacity: dimOpacity,
        ...look,
        filter: [look.filter, dimFilter].filter(Boolean).join(" ") || undefined,
      }}
    >
      <defs>
        <linearGradient id={`bg${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={layer.bgFrom || "#2b4574"} />
          <stop offset="100%" stopColor={layer.bgTo || "#0a0d1a"} />
        </linearGradient>
      </defs>
      <rect width={STAGE_W} height={STAGE_H} fill={`url(#bg${uid})`} />

      {/* gentle idle float around the stage center */}
      <g
        className={styles.crowdIdle}
        style={{
          transformBox: "view-box",
          transformOrigin: `${STAGE_W / 2}px ${HAND_Y}px`,
          animationDuration: "5.5s",
        }}
      >
        <g transform={`translate(${STAGE_W / 2} ${HAND_Y})`}>
          <g
            data-hands-pair
            style={{ transformBox: "fill-box", transformOrigin: "50% 50%" }}
          >
            <image
              data-hands-open
              href={openSrc}
              x={-HAND_SIZE / 2}
              y={-HAND_SIZE / 2}
              width={HAND_SIZE}
              height={HAND_SIZE}
              preserveAspectRatio="xMidYMid meet"
            />
            <image
              data-hands-clap
              href={clapSrc}
              x={-HAND_SIZE / 2}
              y={-HAND_SIZE / 2}
              width={HAND_SIZE}
              height={HAND_SIZE}
              preserveAspectRatio="xMidYMid meet"
              style={{ opacity: 0 }}
            />
          </g>
        </g>
      </g>
    </svg>
  );
}
