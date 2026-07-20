import "./App.css";
import ControlLayout from "./layouts/control/ControlLayout";
import DisplayLayout from "./layouts/display/DisplayLayout";

export default function App(){
  const params=new URLSearchParams(window.location.search);
  const windowtype=params.get("window");

  switch(windowtype)
  {
    case "display":
      return <DisplayLayout/>;
    case "control":
      default:
      return <ControlLayout/>;
  }
}