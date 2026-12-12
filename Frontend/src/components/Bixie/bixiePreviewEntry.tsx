import { createRoot } from "react-dom/client";
import { Preview } from "./BixiePreview";
if(import.meta.env.DEV){
    const root=createRoot(document.getElementById("root")!);
    root.render(<Preview/>);
    if(import.meta.hot)import.meta.hot.dispose(()=>root.unmount());
}
