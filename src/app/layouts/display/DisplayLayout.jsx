import PresentationCanvas from "./PresentationCanvas";

export default function DisplayLayout() {
  return (
    <main style={{ width: "100vw", height: "100vh", background: "#000", overflow: "hidden" }}>
      <PresentationCanvas />
    </main>
  );
}
