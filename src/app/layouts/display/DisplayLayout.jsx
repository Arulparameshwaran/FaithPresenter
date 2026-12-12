import { useEffect, useState } from "react";
import PresentationCanvas from "./PresentationCanvas";
import MediaStage from "../mediaout/MediaStage";
import { useMediaState } from "../../../shared/media";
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

function ProgramView({ media }) {
  return media ? <MediaStage composition="live" /> : <PresentationCanvas />;
}

export default function DisplayLayout() {
  const media = useMediaState();
  // When the media program is on air, displays show the LIVE composition
  // instead of the bible presentation. MediaStage is muted — program audio
  // comes only from the control window's engine.
  const programLive = !!(
    media?.programActive &&
    (media.live?.layers || []).some((l) => l.visible !== false)
  );
  const transType = media?.transition?.type || "cut";
  const fadeMs = media?.transition?.durationMs ?? 600;

  // Animated transition on program-source switches (Verses <-> Lyrics).
  // The incoming view animates over the static outgoing view, then the
  // outgoing view unmounts. "cut" switches instantly.
  const [swap, setSwap] = useState(null); // { from, to, cls }
  const [prevLive, setPrevLive] = useState(programLive);
  if (prevLive !== programLive) {
    // Adjust-state-during-render: start the outgoing/incoming pair the same
    // frame the program source flips, so no cut frame is ever painted.
    setPrevLive(programLive);
    const cls = TRANSITION_CLASS[transType];
    setSwap(cls ? { from: prevLive, to: programLive, cls } : null);
  }

  useEffect(() => {
    if (!swap) return;
    const t = setTimeout(() => setSwap(null), fadeMs + 80);
    return () => clearTimeout(t);
  }, [swap, fadeMs]);

  const current = swap ? swap.to : programLive;

  return (
    <main className={styles.main}>
      {swap && (
        <div className={styles.layer}>
          <ProgramView media={swap.from} />
        </div>
      )}
      <div
        className={`${styles.layer} ${swap ? swap.cls : ""}`}
        style={swap ? { "--tr-dur": `${fadeMs}ms` } : undefined}
      >
        <ProgramView media={current} />
      </div>
    </main>
  );
}
