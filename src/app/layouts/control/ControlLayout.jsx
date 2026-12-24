import { useEffect, useRef, useState } from "react";
import styles from "./ControlLayout.module.css";
import { useMediaState, toggleProgramSource } from "../../../shared/media";

import BibleBrowserProvider from "./BibleBrowserProvider.jsx";
import Toolbar from "./Toolbar/Toolbar.jsx";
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
    //   programToggle — verses ↔ media on ALL enabled live outputs
    //                    (Local Live + Stream Live), workspace unchanged
    //   workspaceToggle — switch the editor workspace Verses ↔ Lyrics
    //   panelCycle    — cycle side panels (History -> Text -> Settings)
    //   ESC           — clear the presentation display (fixed, not rebindable)
    useEffect(() => {
        const onKey = (e) => {
            // Esc dismisses an open side panel first — even while typing in
            // one of its fields (e.g. the stream key input). Only clears
            // the screen when no panel is up and not typing.
            if (e.key === "Escape" && panelRef.current) {
                setPanel(null);
                return;
            }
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
                // L flips Verses ↔ Media on every enabled live output, so
                // the stream follows the local screens even with independent
                // stream decks (mirror mode already applies to both).
                toggleProgramSource(mediaRef.current, window.mediaApi);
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

    // Light-dismiss: any mousedown outside an open side panel closes it.
    // Panels mark their root with data-fp-panel; the click itself still
    // reaches its target (single-click dismiss, no modal overlay).
    useEffect(() => {
        if (!panel) return;
        const onDown = (e) => {
            if (e.target?.closest?.("[data-fp-panel]")) return;
            setPanel(null);
        };
        window.addEventListener("mousedown", onDown, true);
        return () => window.removeEventListener("mousedown", onDown, true);
    }, [panel]);

    return(
    <div className={styles.layout}>
        <BibleBrowserProvider>
            <Toolbar
                workspace={workspace}
                onWorkspace={setWorkspace}
                panel={panel}
                onPanel={togglePanel}
                onCyclePanel={cyclePanel}
            />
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
