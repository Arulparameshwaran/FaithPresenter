import PresentationCanvas from "./PresentationCanvas";
import MediaStage from "../mediaout/MediaStage";
import { useMediaState } from "../../../shared/media";

export default function DisplayLayout() {
  const media = useMediaState();
  // When the media program is on air, displays show the LIVE composition
  // instead of the bible presentation. MediaStage is muted — program audio
  // comes only from the control window's engine.
  const programLive =
    media?.programActive &&
    (media.live?.layers || []).some((l) => l.visible !== false);

  return (
    <main style={{ width: "100vw", height: "100vh", background: "#000", overflow: "hidden" }}>
      {programLive ? <MediaStage composition="live" /> : <PresentationCanvas />}
    </main>
  );
}
