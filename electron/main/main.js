import {app,BrowserWindow} from "electron";
import {fileURLToPath} from "node:url";
import path from "node:path";
let mainWindow;
const __filename=fileURLToPath(import.meta.url);
const __dirname=path.dirname(__filename);
function createMainWindow(){
    mainWindow=new BrowserWindow({
      width:1400,
      height:900,
      minwidth:1000,
      minheight:700,
      autoHideMenuBar:true,
      webPreferences:{
        preload:path.join(__dirname,"../preload/preload.js"),
        contextIsolation:true,
        nodeIntegration:false,
      },
    });
    //Development Server
    mainWindow.loadURL("http://localhost:5173");
    //if you want Devtools
    //mainWindow.webContents.openDevTools();
}
app.whenReady().then(()=>{
    createMainWindow();
    app.on("activate",()=>{
        if(BrowserWindow.getAllWindows().length===0){
            createMainWindow();
        }
    });
});
app.on("window-all-closed",()=>{
    if(process.platform!=="darwin"){
        app.quit();
    }
});