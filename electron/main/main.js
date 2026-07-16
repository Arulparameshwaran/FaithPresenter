import {app} from "electron";
import { createControlWindow } from "../windows/controlWindow.js";
import { createDisplayWindow } from "../windows/displayWindow.js";

let controlWindow;
let displayWindow;

app.whenReady().then(async ()=>{
    controlWindow=await createControlWindow();
    displayWindow=await createDisplayWindow();
    app.on("activate",()=>{
        if(controlWindow===null){
            controlWindow= createControlWindow();
        }
        if(displayWindow===null){
            displayWindow= createDisplayWindow();
        }
    });
});
app.on("windows-all-closed",()=>{
    if(process.platform !="darwin"){
        app.quit();
    }
});