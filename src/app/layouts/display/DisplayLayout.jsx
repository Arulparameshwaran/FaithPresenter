import PresentationCanvas from "./PresentationCanvas";

export default function DisplayLayout(){
    return(
        <main
        style={{
            width:"100vw",
            height:"100vh",
            background:"#ffffff",
            color:"#000000",
            display:"grid",
            placeItems:"center",
            fontSize:"2rem",
            fontFamily:"sans-serif",
        }}
        >
            <PresentationCanvas/>
            <h1>Presentation Display</h1>
        </main>
    )
}