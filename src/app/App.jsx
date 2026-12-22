import "./App.css";
import ControlLayout from "./layouts/control/ControlLayout";
import DisplayLayout from "./layouts/display/DisplayLayout";
import MediaLayout from "./layouts/media/MediaLayout";
import MediaStage from "./layouts/mediaout/MediaStage";

function StageWindow({ composition }) {
  return (
    <main style={{ width: "100vw", height: "100vh", background: "#000", overflow: "hidden" }}>
      <MediaStage composition={composition} />
    </main>
  );
}

export default function App() {
  const params = new URLSearchParams(window.location.search);
  const windowtype = params.get("window");

  switch (windowtype) {
    case "display":
      return <DisplayLayout program="auto" />;
    case "stream":
      return <DisplayLayout program="streamLive" />;
    case "media":
      return <MediaLayout />;
    case "media-preview":
      return <StageWindow composition="preview" />;
    case "media-live":
      return <StageWindow composition="localLive" />;
    case "media-stream":
      return <StageWindow composition="streamLive" />;
    case "control":
    default:
      return <ControlLayout />;
  }
}
