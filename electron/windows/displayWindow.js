import {BrowserWindow} from "electron";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {loadRenderer} from "../config/renderer.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname=path.dirname(__filename);

export async function createDisplayWindow(){
    const window=new BrowserWindow({
        width:1280,
        height:720,
        title:"Presentation Display",
        autoHideMenuBar:true,
        show:true,
        backgroundColor:"#000000",
        webPreferences:{
            preload:path.join(__dirname,"../preload/preload.js"),
            contextIsolation:true,
            nodeIntegration:false,
        },
    });
    await loadRenderer(window,"display");
    return window;
}