import { useEffect, useState } from "react";
import PresentationCanvas from "./PresentationCanvas";
import MediaStage from "../mediaout/MediaStage";
import { useMediaState, programOnAir, displayProgramComp } from "../../../shared/media";
import "../transitions.css";
import styles from "./DisplayLayout.module.css";

const TRANSITION_CLASS = {
  fade: "tr-fade-in",
  "slide-left": "tr-slide-left-in",
  "slide-right": "tr-slide-right-in",
  "slide-up": "tr-slide-up-in",
  "slide-down": "tr-slide-down-in",
  "wipe-left": "tr-wipe-left-in",
  "wipe-right": "tr-wipe-right-in",
  "wipe-up": "tr-wipe-up-in",
  "wipe-down": "tr-wipe-down-in",
};

function ProgramView({ media, composition }) {
  return media ? <MediaStage composition={composition} /> : <PresentationCanvas />;
}

export default function DisplayLayout({ program = "localLive" }) {
  const media = useMediaState();
  // program="auto" (physical display screens) follows the operator's
  // displayProgram — localLive, streamLive, or "selected" (the output being
  // edited in the media workspace) — so the same screens can present any
  // live output without recreating windows.
  const resolved = program === "auto" ? displayProgramComp(media) : program;
  // Each output has its own program-source flag and live composition:
  // physical displays use whichever program displayProgram selects, the
  // hidden stream window uses streamLive. MediaStage is muted — program
  // audio comes only from the control window's engine.
  const mediaOnAir = programOnAir(media, resolved);
  const transType = media?.transition?.type || "cut";
  const fadeMs = media?.transition?.durationMs ?? 600;

  // Animated transition on program-source switches (Verses <-> Lyrics).
  // The incoming view animates over the static outgoing view, then the
  // outgoing view unmounts. "cut" switches instantly.
  const [swap, setSwap] = useState(null); // { from, to, cls }
  const [prevLive, setPrevLive] = useState(mediaOnAir);
  if (prevLive !== mediaOnAir) {
    // Adjust-state-during-render: start the outgoing/incoming pair the same
    // frame the program source flips, so no cut frame is ever painted.
    setPrevLive(mediaOnAir);
    const cls = TRANSITION_CLASS[transType];
    setSwap(cls ? { from: prevLive, to: mediaOnAir, cls } : null);
  }

  useEffect(() => {
    if (!swap) return;
    const t = setTimeout(() => setSwap(null), fadeMs + 80);
    return () => clearTimeout(t);
  }, [swap, fadeMs]);

  const current = swap ? swap.to : mediaOnAir;

  // "auto" displays wait for the first media state so they never flash the
  // wrong program on boot.
  if (program === "auto" && media === null) {
    return <main className={styles.main} />;
  }

  return (
    <main className={styles.main}>
      {swap && (
        <div className={styles.layer}>
          <ProgramView media={swap.from} composition={resolved} />
        </div>
      )}
      <div
        className={`${styles.layer} ${swap ? swap.cls : ""}`}
        style={swap ? { "--tr-dur": `${fadeMs}ms` } : undefined}
      >
        <ProgramView media={current} composition={resolved} />
      </div>
    </main>
  );
}
