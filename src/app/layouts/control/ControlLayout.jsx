import { useEffect } from "react";
import styles from "./ControlLayout.module.css";

import BibleBrowserProvider from "./BibleBrowserProvider.jsx";
import Toolbar from "./Toolbar/Toolbar.jsx";
import Sidebar from "./Sidebar/Sidebar.jsx";
import StatusBar from "./StatusBar/StatusBar.jsx";
import VersesPanel from "./VersesPanel/VersesPanel.jsx";
import ChapterPanel from "./ChapterPanel/ChapterPanel.jsx";

export default function ControlLayout(){
    // ESC clears the presentation display (page-turn animation plays on display)
    useEffect(() => {
        const onKey = (e) => {
            if (e.key !== "Escape") return;
            const tag = e.target?.tagName;
            if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
            window.presenter?.clearScreen();
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, []);

    return(
    <div className={styles.layout}>
        <BibleBrowserProvider>
            <Toolbar/>
            <Sidebar/>
            <ChapterPanel/>
            <VersesPanel/>
            <StatusBar/>
        </BibleBrowserProvider>
    </div>
    );
}
