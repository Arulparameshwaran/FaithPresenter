import { useEffect, useRef, useState } from "react";
import styles from "./ControlLayout.module.css";
import { useMediaState, programOnAir } from "../../../shared/media";

import BibleBrowserProvider from "./BibleBrowserProvider.jsx";
import Toolbar from "./Toolbar/Toolbar.jsx";
import AppMenu from "./AppMenu.jsx";
import VersesBar from "./VersesBar.jsx";
import Sidebar from "./Sidebar/Sidebar.jsx";
import StatusBar from "./StatusBar/StatusBar.jsx";
import VersesPanel from "./VersesPanel/VersesPanel.jsx";
import ChapterPanel from "./ChapterPanel/ChapterPanel.jsx";
import SettingsPanel from "./SettingsPanel/SettingsPanel.jsx";
import StreamPanel from "./StreamPanel.jsx";
import HistoryPanel from "./HistoryPanel/HistoryPanel.jsx";
import TextPanel from "./TextPanel/TextPanel.jsx";
import MediaLayout from "../media/MediaLayout.jsx";
import MediaEngine from "../media/MediaEngine.jsx";
import { actionForCode, getHotkeys } from "../media/hotkeys";

// Side-panel cycle order for the T hotkey (verses workspace).
const PANEL_CYCLE = ["history", "text", "settings", "stream"];

export default function ControlLayout(){
    // "verses" = bible editor, "lyrics" = media/lyrics stage editor — one
    // control window toggled between both.
    const [workspace, setWorkspace] = useState("verses");
    // Side panel open at a time: history | text | settings | null
    const [panel, setPanel] = useState(null);
    const media = useMediaState();
    const mediaRef = useRef(media);
    const workspaceRef = useRef(workspace);
    const panelRef = useRef(panel);
    useEffect(() => {
        mediaRef.current = media;
        workspaceRef.current = workspace;
        panelRef.current = panel;
    }, [media, workspace, panel]);

    const togglePanel = (name) =>
        setPanel((p) => (p === name ? null : name));

    // Same cycle the Y hotkey performs — shared with the app menu bar.
    const cyclePanel = () => {
        if (workspaceRef.current !== "verses") return;
        setPanel((p) => {
            const i = p == null ? -1 : PANEL_CYCLE.indexOf(p);
            return i + 1 >= PANEL_CYCLE.length ? null : PANEL_CYCLE[i + 1];
        });
    };

    // Restore the persisted always-on-top preference (Settings → General).
    // Only enforced once the user has explicitly toggled it.
    useEffect(() => {
        let want = null;
        try { want = localStorage.getItem("fp-alwaysOnTop"); } catch { /* storage blocked */ }
        if (want == null || !window.appApi?.isAlwaysOnTop) return;
        const desired = want === "1";
        window.appApi.isAlwaysOnTop()
            .then((on) => {
                if (!!on !== desired) window.appApi.toggleAlwaysOnTop?.();
            })
            .catch(() => {});
    }, []);

    // Global keys (ignored while typing in fields). Bindings come from the
    // rebindable hotkey map (media HotkeyEditor → ⌨ Keys):
    //   programToggle — verses ↔ lyrics ON AIR only (workspace unchanged)
    //   workspaceToggle — switch the editor workspace Verses ↔ Lyrics
    //   panelCycle    — cycle side panels (History -> Text -> Settings)
    //   ESC           — clear the presentation display (fixed, not rebindable)
    useEffect(() => {
        const onKey = (e) => {
            const tag = e.target?.tagName;
            if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA" || e.target?.isContentEditable) return;
            if (e.key === "Escape") {
                window.presenter?.clearScreen();
                return;
            }
            if (e.ctrlKey || e.metaKey || e.altKey) return;
            const action = actionForCode(getHotkeys(), e.code);
            if (!action) return;
            if (action === "programToggle") {
                const m = mediaRef.current;
                const api = window.mediaApi;
                if (!api) return;
                // L toggles the LOCAL program only; streamLive has separate
                // controls in the media editor so outputs stay independent.
                if (programOnAir(m, "localLive")) {
                    api.setProgramActive("localLive", false);
                } else {
                    const liveEmpty = !(m?.localLive?.layers || []).length;
                    if (liveEmpty && (m?.preview?.layers || []).length) api.take("localLive");
                    api.setProgramActive("localLive", true);
                }
                return;
            }
            if (action === "workspaceToggle") {
                setWorkspace((w) => (w === "verses" ? "lyrics" : "verses"));
                return;
            }
            if (action === "panelCycle") {
                if (workspaceRef.current !== "verses") return;
                const cur = panelRef.current;
                const i = cur == null ? -1 : PANEL_CYCLE.indexOf(cur);
                const next = i + 1 >= PANEL_CYCLE.length ? null : PANEL_CYCLE[i + 1];
                setPanel(next);
            }
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, []);

    return(
    <div className={styles.layout}>
        <BibleBrowserProvider>
            <Toolbar workspace={workspace} onWorkspace={setWorkspace} panel={panel} onPanel={togglePanel}/>
            <AppMenu workspace={workspace} onWorkspace={setWorkspace} onPanel={togglePanel} onCyclePanel={cyclePanel}/>
            {workspace === "verses" ? (
                <>
                    <VersesBar panel={panel} onPanel={togglePanel}/>
                    <Sidebar/>
                    <ChapterPanel/>
                    <VersesPanel/>
                </>
            ) : (
                <div className={styles.lyricsHost}>
                    <MediaLayout embedded />
                </div>
            )}
            <StatusBar/>
            {/* Side panels — rendered once here so the T hotkey and both
                bars share a single open/close state. */}
            {panel === "settings" && <SettingsPanel onClose={() => setPanel(null)} />}
            {panel === "stream" && <StreamPanel onClose={() => setPanel(null)} />}
            {workspace === "verses" && panel === "history" && <HistoryPanel onClose={() => setPanel(null)} />}
            {workspace === "verses" && panel === "text" && <TextPanel onClose={() => setPanel(null)} />}
            {/* Single audio/clock authority for all comps — always mounted,
                independent of which workspace is visible. */}
            <MediaEngine />
        </BibleBrowserProvider>
    </div>
    );
}
