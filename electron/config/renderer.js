import path from "node:path";
import {fileURLToPath} from "node:url";

const __filename=fileURLToPath(import.meta.url);
const __dirname=path.dirname(__filename);

// Packaged builds set APP_PACKAGED in main.js before any window loads
// (app.isPackaged). Evaluated lazily so module import order doesn't matter.
const isDev=()=>!process.env.APP_PACKAGED;

const DEV_SERVER_URL="http://localhost:5173";
const PROD_INDEX=path.join(
    __dirname,
    "../../dist/index.html");

/**
 * True when `url` is one of this app's own renderer documents — the Vite
 * dev server in development, the packaged dist/index.html in production.
 * Used by IPC sender validation, permission handlers and navigation
 * guards to distinguish app windows from external content.
 */
export function isAppRendererUrl(url){
    if(typeof url!=="string"||!url)return false;
    if(isDev())return url.startsWith(`${DEV_SERVER_URL}/`);
    return url.startsWith("file://")&&url.includes("/dist/index.html");
}

    export async function loadRenderer(window,windowtype){
        if(isDev()){
            await window.loadURL(`${DEV_SERVER_URL}/?window=${windowtype}`);
        }else{
            await window.loadFile(PROD_INDEX,{search:`window=${windowtype}`});
        }
        
    }