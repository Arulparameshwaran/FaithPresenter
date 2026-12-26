import {BrowserWindow} from "electron";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {loadRenderer} from "../config/renderer.js";
import {hardenAppWindow} from "./hardening.js";


const __filename=fileURLToPath(import.meta.url);
const __dirname=path.dirname(__filename);

export async function createControlWindow(){
    const window=new BrowserWindow({
        width:1400,
        height:900,
        minWidth:1000,
        minHeight:700,
        autoHideMenuBar:true,
        title:"FaithPresenter",
        icon:path.join(__dirname,"../assets/logo.png"),
        backgroundColor:"#1e1e1e",
        webPreferences:{
            preload:path.join(__dirname,"../preload/preload.cjs"),
            contextIsolation:true,
            nodeIntegration:false,
            sandbox:true,
        },
    });
    hardenAppWindow(window);
    await loadRenderer(window,"control");
   
    return window;
}