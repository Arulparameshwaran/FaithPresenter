import { useState } from "react";
import { CaretField, PptSlideNav } from "./shotUi";
import { AUDIO_TYPES } from "./shotConsts";
import ShotProperties from "./ShotProperties";
import ShotFilters from "./ShotFilters";
import ShotSource from "./ShotSource";
import ShotAudio from "./ShotAudio";
import { TextContent, TextStyle, TextGeometry } from "./TextTabs";

import CrowdClap from "./CrowdClap";
import styles from "./MediaLayout.module.css";

/**
 * Wirecast-style tabbed Shot Editor. The header always shows the shot's
 * type chip, editable name, parent layer and a mute shortcut; below it a
 * compact tab strip shows only the tabs relevant to the shot type.
 */

// [tabId, label] per shot type — first entry is the default tab.
const TABS = {
  image: [
    ["properties", "Properties"],
    ["filters", "Filters"],
    ["source", "Source"],
  ],
  video: [
    ["properties", "Properties"],
    ["audio", "Audio"],
    ["filters", "Filters"],
    ["source", "Video"],
  ],
  camera: [
    ["properties", "Properties"],
    ["audio", "Audio"],
    ["filters", "Filters"],
    ["source", "Camera"],
  ],
  audio: [
    ["audio", "Audio"],
    ["source", "Source"],
  ],
  mic: [
    ["audio", "Audio"],
    ["source", "Microphone"],
  ],
  text: [
    ["content", "Content"],
    ["style", "Style"],
  ],
  ppt: [
    ["properties", "Properties"],
    ["filters", "Filters"],
    ["slides", "Slides"],
  ],
  crowd: [
    ["clap", "Clap"],
    ["properties", "Properties"],
    ["filters", "Filters"],
  ],
};

const TAB_KEY = "fp-shotprops-tab";

function loadTabPrefs() {
  try {
    return JSON.parse(localStorage.getItem(TAB_KEY)) || {};
  } catch {
    return {};
  }
}

const TYPE_LABEL = {
  image: "Image",
  video: "Video",
  audio: "Audio",
  camera: "Camera",
  mic: "Mic",
  text: "Text",
  ppt: "PPT",
  crowd: "Crowd",
};

export default function ShotProps({ shot, layers, layer, comp, onPatch }) {
  const [tabPrefs, setTabPrefs] = useState(loadTabPrefs);
  if (!shot) return null;
  const type = shot.type || layer?.type || "image";
  const tabs = TABS[type] || TABS.image;
  const stored = tabPrefs[type];
  const active = tabs.some(([id]) => id === stored) ? stored : tabs[0][0];

  const setTab = (id) => {
    setTabPrefs((p) => {
      const next = { ...p, [type]: id };
      try {
        localStorage.setItem(TAB_KEY, JSON.stringify(next));
      } catch {
        /* storage blocked */
      }
      return next;
    });
  };

  const layerIndex = layers.findIndex((l) => l.id === layer?.id);
  const layerNum = layerIndex >= 0 ? layers.length - layerIndex : null;
  const hasAudio = AUDIO_TYPES.has(type);

  const body = (() => {
    switch (active) {
      case "properties":
        return type === "text" ? null : <ShotProperties shot={shot} layer={layer} onPatch={onPatch} />;
      case "filters":
        return <ShotFilters shot={shot} onPatch={onPatch} />;
      case "source":
        return <ShotSource shot={shot} onPatch={onPatch} />;
      case "audio":
        return <ShotAudio shot={shot} onPatch={onPatch} />;
      case "content":
        return (
          <>
            <TextContent shot={shot} layers={layers} layer={layer} onPatch={onPatch} />
            <TextGeometry shot={shot} layer={layer} onPatch={onPatch} />
          </>
        );
      case "style":
        return <TextStyle shot={shot} onPatch={onPatch} />;
      case "slides":
        return <PptSlideNav shot={shot} onPatch={onPatch} />;
      case "clap":
        return <CrowdClap shot={shot} comp={comp} onPatch={onPatch} />;
      default:
        return null;
    }
  })();

  return (
    <div className={styles.shotProps}>
      {/* Shot header — type chip, name, layer, mute */}
      <div className={styles.shotHead}>
        <span className={styles.typeChip} data-type={type} title={TYPE_LABEL[type] || type}>
          {TYPE_LABEL[type] || type}
        </span>
        <CaretField
          className={styles.textInput}
          value={shot.name || ""}
          onCommit={(v) => onPatch({ name: v })}
          resetKey={shot.id}
          aria-label="Shot name"
        />
        {hasAudio && (
          <button
            className={`${styles.iconBtn} ${shot.muted ? styles.iconBtnOff : ""}`}
            onClick={() => onPatch({ muted: !shot.muted })}
            title={shot.muted ? "Unmute shot audio" : "Mute shot audio"}
            aria-label={shot.muted ? "Unmute shot audio" : "Mute shot audio"}
            aria-pressed={!!shot.muted}
          >
            <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M11 5 6 9H2v6h4l5 4z" />
              {shot.muted ? (
                <>
                  <line x1="22" y1="9" x2="16" y2="15" />
                  <line x1="16" y1="9" x2="22" y2="15" />
                </>
              ) : (
                <path d="M15.5 8.5a5 5 0 0 1 0 7" />
              )}
            </svg>
          </button>
        )}
      </div>
      <div className={styles.shotSub}>
        {layer?.name || "Layer"}
        {layerNum != null && <span className={styles.mono}> · L{layerNum}</span>}
        {shot.id && <span className={styles.mono} title="Shot id"> · {String(shot.id).slice(-4)}</span>}
      </div>

      {/* Context tabs */}
      <div className={styles.tabStrip} role="tablist">
        {tabs.map(([id, label]) => (
          <button
            key={id}
            role="tab"
            aria-selected={active === id}
            className={`${styles.tabBtn} ${active === id ? styles.tabBtnActive : ""}`}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      <div className={styles.tabBody}>{body}</div>
    </div>
  );
}
