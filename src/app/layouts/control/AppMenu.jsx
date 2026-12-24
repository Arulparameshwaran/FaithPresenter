import { useEffect, useRef, useState } from "react";
import styles from "./AppMenu.module.css";
import logoFull from "../../../assets/logo.png";
import { useMediaState, mediaApi, programOnAir, toggleProgramSource, COMP_LABELS, draftForLiveOutput, outputEnabled } from "../../../shared/media";
import { HOTKEY_ACTIONS, getHotkeys, codeLabel } from "../media/hotkeys";

function MenuItem({ item, onClose }) {
  if (item.sep) return <div className={styles.sep} />;
  return (
    <button
      className={styles.item}
      disabled={item.disabled}
      onClick={() => {
        onClose();
        item.action?.();
      }}
    >
      <span className={styles.check}>{item.checked ? "✓" : ""}</span>
      <span className={styles.itemLabel}>{item.label}</span>
      {item.hint && <span className={styles.hint}>{item.hint}</span>}
    </button>
  );
}

/**
 * Application menus (File / Program / View / Window / Help), rendered inline
 * inside the top Toolbar header and wired to FaithPresenter's common
 * functions. Workspace/panel actions are delegated to ControlLayout via props
 * so they share state with the bars and hotkeys.
 */
export default function AppMenu({ workspace, onWorkspace, onPanel, onCyclePanel }) {
  const [open, setOpen] = useState(null); // menu index
  const [aboutOpen, setAboutOpen] = useState(false);
  const [version, setVersion] = useState("");
  const rootRef = useRef(null);
  const media = useMediaState();
  const api = mediaApi();

  const toggleProgram = (comp = "localLive") => {
    if (!api) return;
    if (programOnAir(media, comp)) {
      api.setProgramActive(comp, false);
    } else {
      const liveEmpty = !(media?.[comp]?.layers || []).length;
      const draft = draftForLiveOutput(media, comp);
      if (liveEmpty && (media?.[draft]?.layers || []).length) api.take(comp);
      api.setProgramActive(comp, true);
    }
  };

  const menus = [
    {
      title: "File",
      items: [
        { label: "Clear screen", hint: "Esc", action: () => window.presenter?.clearScreen() },
        { sep: true },
        { label: "Display settings…", action: () => onPanel?.("settings") },
        { sep: true },
        { label: "Reload window", action: () => window.appApi?.reload() },
        { sep: true },
        { label: "Quit", hint: "Ctrl+Q", action: () => window.appApi?.quit() },
      ],
    },
    {
      title: "Program",
      items: [
        {
          label: "Toggle Verses ↔ Media on all outputs",
          hint: "L",
          action: () => toggleProgramSource(media, api),
        },
        { sep: true },
        // Outputs disabled for the session (workspace gear menu) are
        // hidden here too — their compositions still exist for the stream
        // capture path but have no program controls.
        ...(outputEnabled(media, "localLive")
          ? [
              {
                label: `Toggle ${COMP_LABELS.localLive}: Verses ↔ Lyrics`,
                checked: programOnAir(media, "localLive"),
                action: () => toggleProgram("localLive"),
              },
            ]
          : []),
        ...(outputEnabled(media, "streamLive")
          ? [
              {
                label: `Toggle ${COMP_LABELS.streamLive}: Verses ↔ Media`,
                checked: programOnAir(media, "streamLive"),
                action: () => toggleProgram("streamLive"),
              },
            ]
          : []),
        { sep: true },
        ...(outputEnabled(media, "localLive")
          ? [
              { label: "Take Preview → Local Live", hint: "Space", action: () => api?.take("localLive") },
              { label: "Clear Local Live", action: () => api?.clearLive("localLive") },
            ]
          : []),
        ...(outputEnabled(media, "streamLive")
          ? [
              { label: "Take Preview → Stream Live", action: () => api?.take("streamLive") },
              { label: "Clear Stream Live", action: () => api?.clearLive("streamLive") },
            ]
          : []),
        { sep: true },
        {
          label: media?.windows?.preview ? "Close Preview monitor" : "Open Preview monitor",
          action: () => (media?.windows?.preview ? api?.closePreview() : api?.openPreview()),
        },
        {
          label: media?.windows?.localLive ? "Close Local Live monitor" : "Open Local Live monitor",
          action: () => (media?.windows?.localLive ? api?.closeLive() : api?.openLive()),
        },
        {
          label: media?.windows?.streamLive ? "Close Stream Live monitor" : "Open Stream Live monitor",
          action: () => (media?.windows?.streamLive ? api?.closeStreamLive() : api?.openStreamLive()),
        },
        { label: "Fullscreen Local Live monitor", action: () => api?.fullscreenLive() },
        { label: "Open media editor window", action: () => api?.focusMedia() },
      ],
    },
    {
      title: "View",
      items: [
        { label: "Verses workspace", checked: workspace === "verses", action: () => onWorkspace?.("verses") },
        { label: "Lyrics / Media workspace", checked: workspace === "lyrics", action: () => onWorkspace?.("lyrics") },
        { sep: true },
        { label: "Cycle panels", hint: "Y", disabled: workspace !== "verses", action: () => onCyclePanel?.() },
        { label: "History", hint: "Y", disabled: workspace !== "verses", action: () => onPanel?.("history") },
        { label: "Text slides", disabled: workspace !== "verses", action: () => onPanel?.("text") },
        { label: "Display settings", action: () => onPanel?.("settings") },
        { label: "Stream settings…", action: () => onPanel?.("stream") },
        { sep: true },
        {
          label: "Rebind keyboard shortcuts…",
          action: () => window.dispatchEvent(new Event("fp:open-keys")),
        },
        { sep: true },
        { label: "Reload window", action: () => window.appApi?.reload() },
        { label: "Toggle fullscreen", action: () => window.appApi?.toggleFullscreen() },
        { label: "Always on top", action: () => window.appApi?.toggleAlwaysOnTop() },
      ],
    },
    {
      title: "Window",
      items: [
        { label: "Minimize", action: () => window.appApi?.minimize() },
        { sep: true },
        {
          label: media?.windows?.preview ? "Preview monitor (open)" : "Preview monitor",
          checked: !!media?.windows?.preview,
          action: () => (media?.windows?.preview ? api?.closePreview() : api?.openPreview()),
        },
        {
          label: media?.windows?.localLive ? "Local Live monitor (open)" : "Local Live monitor",
          checked: !!media?.windows?.localLive,
          action: () => (media?.windows?.localLive ? api?.closeLive() : api?.openLive()),
        },
        {
          label: media?.windows?.streamLive ? "Stream Live monitor (open)" : "Stream Live monitor",
          checked: !!media?.windows?.streamLive,
          action: () => (media?.windows?.streamLive ? api?.closeStreamLive() : api?.openStreamLive()),
        },
        { label: "Fullscreen Local Live monitor", action: () => api?.fullscreenLive() },
      ],
    },
    {
      title: "Help",
      items: [
        { label: "Keyboard shortcuts…", action: () => setAboutOpen(true) },
        { sep: true },
        {
          label: "About FaithPresenter",
          action: async () => {
            const v = await window.appApi?.getVersion?.().catch(() => "");
            setVersion(v || "");
            setAboutOpen(true);
          },
        },
      ],
    },
  ];

  // Close dropdown on outside click / Escape.
  useEffect(() => {
    if (open == null) return;
    const onDown = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) setOpen(null);
    };
    const onKey = (e) => {
      if (e.key === "Escape") setOpen(null);
    };
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  // The About dialog has no dropdown state — give it its own Escape close.
  useEffect(() => {
    if (!aboutOpen) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") setAboutOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [aboutOpen]);

  const hk = getHotkeys();

  return (
    <div className={styles.menubar} ref={rootRef}>
      {menus.map((m, i) => (
        <div key={m.title} className={styles.menu}>
          <button
            className={`${styles.menuTitle} ${open === i ? styles.menuTitleOpen : ""}`}
            onClick={() => setOpen((o) => (o === i ? null : i))}
            onMouseEnter={() => open != null && setOpen(i)}
          >
            {m.title}
          </button>
          {open === i && (
            <div className={styles.dropdown}>
              {m.items.map((item, j) => (
                <MenuItem key={j} item={item} onClose={() => setOpen(null)} />
              ))}
            </div>
          )}
        </div>
      ))}

      {aboutOpen && (
        <div className={styles.overlay} onClick={() => setAboutOpen(false)}>
          <div className={styles.about} onClick={(e) => e.stopPropagation()}>
            <div className={styles.aboutLogo}>
              <img src={logoFull} alt="FaithPresenter logo" draggable={false} />
            </div>
            <div className={styles.aboutTitle}>FaithPresenter{version ? ` v${version}` : ""}</div>
            <div className={styles.aboutSub}>Worship &amp; bible presentation</div>
            <div className={styles.aboutSection}>Keyboard shortcuts</div>
            <div className={styles.hkList}>
              {HOTKEY_ACTIONS.map((a) => (
                <div key={a.id} className={styles.hkRow}>
                  <span>{a.label}</span>
                  <span className={styles.hkKey}>{codeLabel(hk[a.id])}</span>
                </div>
              ))}
              <div className={styles.hkRow}>
                <span>Clear screens</span>
                <span className={styles.hkKey}>Esc</span>
              </div>
            </div>
            <div className={styles.aboutHint}>
              Rebind keys via View → Rebind keyboard shortcuts in the Lyrics workspace.
            </div>
            <button className={styles.aboutClose} onClick={() => setAboutOpen(false)}>
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
