import path from "node:path";
import {fileURLToPath} from "node:url";

const __filename=fileURLToPath(import.meta.url);
const __dirname=path.dirname(__filename);

const isDev=!process.env.APP_PACKAGED;

const DEV_SERVER_URL="http://localhost:5173";
const PROD_INDEX=path.join(
    __dirname,
    "../../dist/index.html");

    export async function loadRenderer(window,windowtype){
        if(isDev){
            await window.loadURL(`${DEV_SERVER_URL}/?window=${windowtype}`);
        }else{
            await window.loadFile(PROD_INDEX,{search:`window=${windowtype}`});
        }
        
    }