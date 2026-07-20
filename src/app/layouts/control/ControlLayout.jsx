import styles from "./ControlLayout.module.css";

import Toolbar from "./Toolbar/Toolbar.jsx";
import Sidebar from "./Sidebar/Sidebar.jsx";
import StatusBar from "./StatusBar/StatusBar.jsx";
import VersesPanel from "./VersesPanel/VersesPanel.jsx";
import ChapterPanel from "./ChapterPanel/ChapterPanel.jsx";

export default function ControlLayout(){
    return(
    <div className={styles.layout}>
        <Toolbar/>
        <Sidebar/>
        <ChapterPanel/>
        <VersesPanel/>
        <StatusBar/>
    </div>
    );
}