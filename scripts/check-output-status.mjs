import assert from "node:assert/strict";
import { MediaStore } from "../electron/state/mediaStore.js";
import {
  localOutputStatus,
  streamOutputStatus,
} from "../src/shared/outputStatus.js";

// ---------- output status model ----------

const mediaOn = {
  programs: { localLive: true, streamLive: false },
  localLive: { layers: [{ id: "l1", visible: true, shots: [], activeShot: null }] },
  streamLive: { layers: [] },
};
assert.equal(localOutputStatus(mediaOn, "localLive").key, "onair");
assert.equal(localOutputStatus(mediaOn, "localLive").label, "ON AIR");
assert.equal(localOutputStatus(mediaOn, "streamLive").key, "standby");
// Local on-air must not leak into the stream status.
assert.equal(streamOutputStatus({ state: "offline" }).key, "offline");
assert.equal(streamOutputStatus(null).key, "standby");
assert.equal(streamOutputStatus({ state: "connecting" }).key, "connecting");
assert.equal(streamOutputStatus({ state: "live" }).key, "onair");
assert.equal(streamOutputStatus({ state: "reconnecting" }).key, "reconnecting");
assert.equal(streamOutputStatus({ state: "error" }).key, "error");
assert.equal(streamOutputStatus({ state: "stopping" }).key, "stopping");

// ---------- MediaStore: two independent draft/live pairs ----------

const store = new MediaStore(null);
const textShot = (text) => ({
  type: "text",
  text,
  geom: { x: 0, y: 0, w: 100, h: 100 },
});
const shotOf = (comp, layerId) =>
  store.state[comp].layers.find((l) => l.id === layerId).shots[0];

// Local draft (preview) and stream draft (streamPreview) each get content.
const { layerId: pvLayer } = store.addLayer("preview", "text", textShot("local draft"));
const { layerId: spLayer } = store.addLayer("streamPreview", "text", textShot("stream draft"));

// take(localLive) sources preview; take(streamLive) sources streamPreview.
store.take("localLive");
store.take("streamLive");
assert.equal(store.state.localLive.takeSeq, 1);
assert.equal(store.state.streamLive.takeSeq, 1);
assert.equal(shotOf("localLive", pvLayer).text, "local draft");
assert.equal(shotOf("streamLive", spLayer).text, "stream draft");
// The stream live output must NOT contain the local draft's layer.
assert.ok(!store.state.streamLive.layers.some((l) => l.id === pvLayer));
assert.ok(!store.state.localLive.layers.some((l) => l.id === spLayer));
// Drafts stay independent of each other and of the lives.
assert.equal(shotOf("preview", pvLayer).text, "local draft");
assert.equal(shotOf("streamPreview", spLayer).text, "stream draft");

// Editing localLive must not touch streamLive, streamPreview or preview.
store.updateShot("localLive", pvLayer, shotOf("localLive", pvLayer).id, {
  text: "local only",
});
assert.equal(shotOf("streamLive", spLayer).text, "stream draft");
assert.equal(shotOf("preview", pvLayer).text, "local draft");
assert.equal(shotOf("streamPreview", spLayer).text, "stream draft");

// Editing streamLive must not touch localLive or either draft.
store.updateShot("streamLive", spLayer, shotOf("streamLive", spLayer).id, {
  text: "stream only",
});
assert.equal(shotOf("localLive", pvLayer).text, "local only");
assert.equal(shotOf("streamPreview", spLayer).text, "stream draft");

// Editing the stream DRAFT must not touch the local draft.
store.updateShot("streamPreview", spLayer, shotOf("streamPreview", spLayer).id, {
  text: "stream draft v2",
});
assert.equal(shotOf("preview", pvLayer).text, "local draft");
assert.equal(shotOf("streamLive", spLayer).text, "stream only"); // live untouched by draft edit

// Re-taking streamLive pulls from streamPreview (v2), localLive untouched.
store.take("streamLive");
assert.equal(shotOf("streamLive", spLayer).text, "stream draft v2");
assert.equal(store.state.streamLive.takeSeq, 2);
assert.equal(shotOf("localLive", pvLayer).text, "local only");
assert.equal(store.state.localLive.takeSeq, 1);

// Clear one output: the other keeps its layers and takeSeq.
store.clearLive("localLive");
assert.ok(store.state.localLive.layers.every((l) => l.previewOff));
assert.equal(store.state.localLive.takeSeq, 1); // clear must not bump takeSeq
assert.ok(store.state.streamLive.layers.every((l) => !l.previewOff));
assert.equal(store.state.streamLive.takeSeq, 2);

// take() auto-enables the media program on the target output when the taken
// deck has visual content — taking to air means showing it.
assert.deepEqual(store.state.programs, { localLive: true, streamLive: true });

// Program flags are independent (reset first — takes above enabled both).
store.setProgramActive("localLive", false);
store.setProgramActive("streamLive", false);
store.setProgramActive("streamLive", true);
assert.equal(store.state.programs.streamLive, true);
assert.equal(store.state.programs.localLive, false);
store.setProgramActive("localLive", true);
assert.deepEqual(store.state.programs, { localLive: true, streamLive: true });

// displayProgram routing is untouched by take/clear/edit operations.
assert.equal(store.state.displayProgram, "localLive");
store.setDisplayProgram("streamLive");
assert.equal(store.state.displayProgram, "streamLive");
store.setDisplayProgram("localLive");

// restoreCompositions: legacy preset (preview only) seeds streamPreview
// from the local draft; explicit streamPreview wins.
store.restoreCompositions({ preview: [{ id: "x", type: "text", name: "T", shots: [textShot("p")], activeShot: null }] });
assert.ok(store.state.streamPreview.layers.length > 0);
store.restoreCompositions({
  preview: [{ id: "x", type: "text", name: "T", shots: [textShot("p")], activeShot: null }],
  streamPreview: [{ id: "y", type: "text", name: "S", shots: [textShot("sp")], activeShot: null }],
});
assert.equal(store.state.streamPreview.layers[0].shots[0].text, "sp");

// ---------- session output controls + stream mirror ----------
// (restoreCompositions above reset the live comps to empty decks; preview
// now holds layer "x"/text "p", streamPreview layer "y"/text "sp".)

// Outputs default to enabled; streamSource defaults to "own".
assert.deepEqual(store.state.outputs, { localLive: true, streamLive: true });
assert.equal(store.state.streamSource, "own");

// Disabling streamLive moves liveTarget/displayProgram off it.
store.setLiveTarget("streamLive");
store.setDisplayProgram("streamLive");
store.setOutputEnabled("streamLive", false);
assert.equal(store.state.outputs.streamLive, false);
assert.equal(store.state.liveTarget, "localLive");
assert.equal(store.state.displayProgram, "localLive");
store.setOutputEnabled("streamLive", true);
assert.equal(store.state.outputs.streamLive, true);

const layerShot = (comp, layerId) =>
  store.state[comp].layers.find((l) => l.id === layerId)?.shots?.[0];

// Mirror mode: streamLive follows localLive — take/clear/program flag sync.
store.setStreamSource("local");
assert.equal(store.state.streamSource, "local");
store.take("localLive"); // preview -> localLive, mirrored onto streamLive
assert.equal(layerShot("localLive", "x")?.text, "p");
assert.equal(layerShot("streamLive", "x")?.text, "p");
assert.equal(store.state.programs.streamLive, store.state.programs.localLive);
// A take aimed at streamLive is redirected through localLive in mirror mode.
const xShotId = store.state.preview.layers.find((l) => l.id === "x").shots[0].id;
store.updateShot("preview", "x", xShotId, { text: "mirror v2" });
store.take("streamLive");
assert.equal(layerShot("localLive", "x")?.text, "mirror v2");
assert.equal(layerShot("streamLive", "x")?.text, "mirror v2");
// Program-source flag mirrors both ways.
store.setProgramActive("localLive", false);
assert.equal(store.state.programs.streamLive, false);
store.setProgramActive("streamLive", true);
assert.equal(store.state.programs.localLive, true);
// Clear mirrors to both outputs.
store.clearLive("localLive");
assert.ok(store.state.streamLive.layers.every((l) => l.previewOff));
assert.ok(store.state.localLive.layers.every((l) => l.previewOff));
// Back to independent decks: streamLive takes from streamPreview again.
store.setStreamSource("own");
assert.equal(store.state.streamSource, "own");
store.take("streamLive");
assert.equal(layerShot("streamLive", "y")?.text, "sp");
assert.equal(layerShot("localLive", "x")?.text, "mirror v2");

console.log("check-output-status: all assertions passed");
