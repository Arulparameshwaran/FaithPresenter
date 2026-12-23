import { useEffect, useRef, useState } from "react";
import styles from "./SettingsPanel.module.css";
import logoFull from "../../../../assets/logo.png";
import ColorPicker from "../../../../shared/components/ColorPicker.jsx";
import { usePresenterState } from "../../../../shared/presenter";
import { useMediaState, mediaApi } from "../../../../shared/media";
import { useBibleBrowser } from "../bibleBrowser";
import { importBibleFile } from "../../../../services/bible";
import { DEFAULT_SETTINGS } from "../../../../../electron/state/presenterStore.js";
import { serializeLayers } from "../../../../../electron/state/mediaStore.js";

const FONT_FAMILIES = [
  { id: "ta-sans", label: "Tamil – Sans", value: '"Noto Sans Tamil","Noto Serif Tamil","Latha","Nirmala UI",sans-serif' },
  { id: "ta-serif", label: "Tamil – Serif", value: '"Noto Serif Tamil","Noto Sans Tamil","Latha","Nirmala UI",serif' },
  { id: "ta-slanted", label: "Tamil – Slanted", value: '"Noto Serif Tamil Slanted","Noto Serif Tamil","Latha",serif' },
  { id: "en-sans", label: "English – Sans", value: '"Noto Sans","Segoe UI",Arial,sans-serif' },
  { id: "en-serif", label: "English – Serif", value: 'Georgia,"Times New Roman",serif' },
  { id: "mono", label: "Monospace", value: 'Consolas,"Courier New",monospace' },
];

const FONT_SIZES = [
  { id: "small", label: "Small" },
  { id: "medium", label: "Medium" },
  { id: "large", label: "Large" },
  { id: "xlarge", label: "Extra Large" },
];

const FONT_WEIGHTS = [
  { id: "400", label: "Normal" },
  { id: "600", label: "Semi-bold" },
  { id: "700", label: "Bold" },
  { id: "800", label: "Extra bold" },
];

// Settings list — left nav groups, one section shown at a time so the panel
// never needs a long scroll. Order here is the nav order.
const NAV = [
  {
    group: "General",
    items: [
      { id: "window", title: "Window" },
      { id: "about", title: "About" },
    ],
  },
  {
    group: "Display",
    items: [
      { id: "font", title: "Font" },
      { id: "colors", title: "Colors" },
      { id: "background", title: "Background" },
      { id: "idle", title: "Idle screen" },
      { id: "animations", title: "Animations" },
      { id: "bibles", title: "Bible versions" },
      { id: "presets", title: "Presets" },
    ],
  },
];
const SECTION_IDS = NAV.flatMap((g) => g.items.map((i) => i.id));
const SECTION_TITLES = Object.fromEntries(
  NAV.flatMap((g) => g.items.map((i) => [i.id, i.title]))
);

const AOT_KEY = "fp-alwaysOnTop";
const SECTION_KEY = "fp-settings-section";

export default function SettingsPanel({ onClose }) {
  const state = usePresenterState();
  const s = state?.settings || DEFAULT_SETTINGS;
  const media = useMediaState();
  const fileRef = useRef(null);
  const pageRef = useRef(null);
  const importRef = useRef(null);
  const { reloadCustomVersions } = useBibleBrowser() || {};
  const [customBibles, setCustomBibles] = useState([]);
  const [importName, setImportName] = useState("");
  const [importing, setImporting] = useState(false);
  const [presets, setPresets] = useState([]);
  const [presetName, setPresetName] = useState("");
  const [appliedPreset, setAppliedPreset] = useState(null);
  const appliedTimer = useRef(null);
  const [section, setSection] = useState(() => {
    try {
      const t = localStorage.getItem(SECTION_KEY);
      return SECTION_IDS.includes(t) ? t : "font";
    } catch {
      return "font";
    }
  });
  const [aot, setAot] = useState(false);
  const [version, setVersion] = useState("");

  const switchSection = (id) => {
    setSection(id);
    try {
      localStorage.setItem(SECTION_KEY, id);
    } catch {
      /* storage blocked */
    }
  };

  const onToggleAot = async () => {
    const next = await window.appApi?.toggleAlwaysOnTop?.().catch(() => null);
    if (typeof next === "boolean") {
      setAot(next);
      try {
        localStorage.setItem(AOT_KEY, next ? "1" : "0");
      } catch {
        /* storage blocked */
      }
    }
  };

  const applyPreset = (p) => {
    update(p.settings);
    // Presets saved before media support have no `media` payload — skip.
    if (p.media && mediaApi()) {
      mediaApi().restoreCompositions(p.media).catch(() => {});
    }
    setAppliedPreset(p.name);
    clearTimeout(appliedTimer.current);
    appliedTimer.current = setTimeout(() => setAppliedPreset(null), 1600);
  };

  useEffect(() => () => clearTimeout(appliedTimer.current), []);

  useEffect(() => {
    window.bibleApi?.customVersions?.()
      .then((list) => setCustomBibles(Array.isArray(list) ? list : []))
      .catch(() => {});
    window.presenter?.listPresets?.()
      .then((list) => setPresets(Array.isArray(list) ? list : []))
      .catch(() => {});
    window.appApi?.isAlwaysOnTop?.()
      .then((v) => setAot(!!v))
      .catch(() => {});
    window.appApi?.getVersion?.()
      .then((v) => setVersion(v || ""))
      .catch(() => {});
  }, []);

  const update = (patch) => window.presenter?.setSettings(patch);

  const onImportBible = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImporting(true);
    try {
      const text = await file.text();
      const name = importName.trim() || file.name.replace(/\.json$/i, "");
      await importBibleFile({ name, text });
      setCustomBibles(await window.bibleApi.customVersions());
      reloadCustomVersions?.();
    } catch (err) {
      alert(`Import failed: ${err.message}`);
    }
    setImporting(false);
    e.target.value = "";
  };

  const onPickImage = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => update({ bgType: "image", bgImage: reader.result });
    reader.readAsDataURL(file);
    e.target.value = "";
  };

  const onPickPageImage = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => update({ pageImage: reader.result });
    reader.readAsDataURL(file);
    e.target.value = "";
  };

  return (
    <aside className={styles.panel} data-fp-panel>
      <div className={styles.header}>
        <span>Settings</span>
        <button className={styles.close} onClick={onClose}>✕</button>
      </div>

      <div className={styles.body}>
        <nav className={styles.nav} aria-label="Settings sections">
          {NAV.map((g) => (
            <div key={g.group} className={styles.navGroup}>
              <div className={styles.navGroupTitle}>{g.group}</div>
              {g.items.map((item) => (
                <button
                  key={item.id}
                  className={`${styles.navItem} ${section === item.id ? styles.navItemActive : ""}`}
                  onClick={() => switchSection(item.id)}
                >
                  {item.title}
                </button>
              ))}
            </div>
          ))}
        </nav>

        <div className={styles.content}>
          <div className={styles.contentTitle}>{SECTION_TITLES[section]}</div>

          {section === "window" && (
            <>
              <label className={styles.row}>
                <span>Always on top</span>
                <input type="checkbox" checked={aot} onChange={onToggleAot} />
              </label>
              <div className={styles.hint}>
                Keeps this control window above other apps — handy while
                projecting or screen-capturing.
              </div>
            </>
          )}

          {section === "about" && (
            <>
              <div className={styles.aboutLogo}>
                <img src={logoFull} alt="FaithPresenter logo" draggable={false} />
              </div>
              <div className={styles.row}>
                <span>FaithPresenter{version ? ` v${version}` : ""}</span>
              </div>
              <div className={styles.hint}>
                Worship &amp; bible presentation. Verses workspace for scripture,
                Lyrics / Media for stage graphics and program audio.
              </div>
            </>
          )}

          {section === "font" && (
            <>
              <label className={styles.row}>
                <span>Family</span>
                <select
                  value={FONT_FAMILIES.find((f) => f.value === s.fontFamily)?.id || "ta-sans"}
                  onChange={(e) => {
                    const f = FONT_FAMILIES.find((x) => x.id === e.target.value);
                    if (f) update({ fontFamily: f.value });
                  }}
                >
                  {FONT_FAMILIES.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
                </select>
              </label>
              <label className={styles.row}>
                <span>Size</span>
                <select value={s.fontSize} onChange={(e) => update({ fontSize: e.target.value })}>
                  {FONT_SIZES.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
                </select>
              </label>
              <label className={styles.row}>
                <span>Weight</span>
                <select value={String(s.fontWeight)} onChange={(e) => update({ fontWeight: Number(e.target.value) })}>
                  {FONT_WEIGHTS.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
                </select>
              </label>
            </>
          )}

          {section === "colors" && (
            <>
              <div className={styles.row}>
                <span>Text</span>
                <ColorPicker value={s.textColor} title="Text color" onChange={(v) => update({ textColor: v })} />
              </div>
              <div className={styles.row}>
                <span>Reference</span>
                <ColorPicker value={s.refColor} title="Reference color" onChange={(v) => update({ refColor: v })} />
              </div>
            </>
          )}

          {section === "background" && (
            <>
              <div className={styles.row}>
                <span>Type</span>
                <div className={styles.radioGroup}>
                  <label><input type="radio" checked={s.bgType === "color"} onChange={() => update({ bgType: "color" })} /> Color</label>
                  <label><input type="radio" checked={s.bgType === "image"} onChange={() => update({ bgType: "image" })} /> Image</label>
                </div>
              </div>
              {s.bgType === "color" ? (
                <div className={styles.row}>
                  <span>Color</span>
                  <ColorPicker value={s.bgColor} title="Background color" onChange={(v) => update({ bgColor: v })} />
                </div>
              ) : (
                <div className={styles.row}>
                  <span>Image</span>
                  <div className={styles.imageControls}>
                    {s.bgImage && <img src={s.bgImage} alt="bg" className={styles.thumb} />}
                    <button className={styles.button} onClick={() => fileRef.current?.click()}>
                      {s.bgImage ? "Change" : "Choose…"}
                    </button>
                    {s.bgImage && (
                      <button className={styles.button} onClick={() => update({ bgImage: null, bgType: "color" })}>
                        Remove
                      </button>
                    )}
                    <input ref={fileRef} type="file" accept="image/*" hidden onChange={onPickImage} />
                  </div>
                </div>
              )}
            </>
          )}

          {section === "idle" && (
            <>
              <label className={styles.row}>
                <span>When nothing is shown</span>
                <select value={s.idleScreen || "background"} onChange={(e) => update({ idleScreen: e.target.value })}>
                  <option value="background">Background only (black / your bg)</option>
                  <option value="book">Animated book page</option>
                </select>
              </label>
              <div className={styles.hint}>
                Applies on app start and after Clear — before the first slide or verse.
              </div>
            </>
          )}

          {section === "animations" && (
            <>
              <label className={styles.row}>
                <span>Bible animations</span>
                <input
                  type="checkbox"
                  checked={s.animations !== false}
                  onChange={(e) => update({ animations: e.target.checked })}
                />
              </label>
              <label className={styles.row}>
                <span>Speed</span>
                <select value={s.animationSpeed || "normal"} onChange={(e) => update({ animationSpeed: e.target.value })}>
                  <option value="slow">Slow</option>
                  <option value="normal">Normal</option>
                  <option value="fast">Fast</option>
                </select>
              </label>
              <div className={styles.row}>
                <span>Page image</span>
                <div className={styles.imageControls}>
                  {s.pageImage && <img src={s.pageImage} alt="page" className={styles.thumb} />}
                  <button className={styles.button} onClick={() => pageRef.current?.click()}>
                    {s.pageImage ? "Change" : "Choose…"}
                  </button>
                  {s.pageImage && (
                    <button className={styles.button} onClick={() => update({ pageImage: null })}>
                      Remove
                    </button>
                  )}
                  <input ref={pageRef} type="file" accept="image/*" hidden onChange={onPickPageImage} />
                </div>
              </div>
              <label className={styles.row} style={{ alignItems: "flex-start" }}>
                <span>Page text</span>
                <textarea
                  className={styles.textArea}
                  style={{ minHeight: "4.5rem" }}
                  rows={3}
                  value={s.pageText || ""}
                  onChange={(e) => update({ pageText: e.target.value })}
                  placeholder="Optional text on every book page"
                />
              </label>
              <div className={styles.hint}>
                Page image wins over page text; with neither, verses are shown. Speed affects the book flip and slide transitions.
              </div>
            </>
          )}

          {section === "bibles" && (
            <>
              {customBibles.length === 0 ? (
                <div className={styles.hint}>No imported versions yet</div>
              ) : (
                customBibles.map((b) => (
                  <div key={b.id} className={styles.row}>
                    <span>{b.name}</span>
                  </div>
                ))
              )}
              <label className={styles.row}>
                <span>Name</span>
                <input
                  className={styles.textInput}
                  value={importName}
                  onChange={(e) => setImportName(e.target.value)}
                  placeholder="Version name"
                />
              </label>
              <div className={styles.row}>
                <span>File</span>
                <div className={styles.imageControls}>
                  <button
                    className={styles.button}
                    onClick={() => importRef.current?.click()}
                    disabled={importing}
                  >
                    {importing ? "Importing…" : "Import .json"}
                  </button>
                  <input
                    ref={importRef}
                    type="file"
                    accept=".json,application/json"
                    hidden
                    onChange={onImportBible}
                  />
                </div>
              </div>
              <div className={styles.hint}>
                Single-file Bible JSON ({`{"Book": [...]}`}, 66 books). Saved on this device and appears in the translation list.
              </div>
            </>
          )}

          {section === "presets" && (
            <>
              <div className={styles.row}>
                <span>Name</span>
                <div className={styles.imageControls} style={{ flex: 1 }}>
                  <input
                    className={styles.textInput}
                    style={{ flex: 1 }}
                    value={presetName}
                    onChange={(e) => setPresetName(e.target.value)}
                    placeholder="e.g. Sunday morning"
                  />
                  <button
                    className={styles.button}
                    disabled={!presetName.trim()}
                    onClick={async () => {
                      // Snapshot display settings AND all media compositions
                      // (preview + both live outputs with their shots) so a preset
                      // restores the whole workspace, not just fonts/colors.
                      const mediaPayload = media
                        ? {
                            preview: serializeLayers(media.preview?.layers || []),
                            streamPreview: serializeLayers(media.streamPreview?.layers || []),
                            localLive: serializeLayers(media.localLive?.layers || []),
                            streamLive: serializeLayers(media.streamLive?.layers || []),
                            programs: media.programs,
                          }
                        : undefined;
                      const list = await window.presenter?.savePreset?.(presetName.trim(), s, mediaPayload);
                      if (list) setPresets(list);
                      setPresetName("");
                    }}
                  >
                    Save current
                  </button>
                </div>
              </div>
              {presets.length === 0 ? (
                <div className={styles.hint}>No saved presets</div>
              ) : (
                presets.map((p) => (
                  <div key={p.name} className={styles.row}>
                    <span>{p.name}</span>
                    <div className={styles.imageControls}>
                      <button
                        className={`${styles.button} ${appliedPreset === p.name ? styles.buttonApplied : ""}`}
                        onClick={() => applyPreset(p)}
                      >
                        {appliedPreset === p.name ? "Applied ✓" : "Apply"}
                      </button>
                      <button
                        className={styles.button}
                        onClick={async () => {
                          const list = await window.presenter?.deletePreset?.(p.name);
                          if (list) setPresets(list);
                        }}
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                ))
              )}
              <div className={styles.hint}>
                Presets snapshot all display settings (font, colors, background, animations) on this device.
              </div>
            </>
          )}
        </div>
      </div>

      <button className={styles.reset} onClick={() => window.presenter?.setSettings(DEFAULT_SETTINGS)}>
        Reset to defaults
      </button>
    </aside>
  );
}
