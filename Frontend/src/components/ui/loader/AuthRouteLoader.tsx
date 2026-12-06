import { WorkspacePanelLoader } from "./WorkspacePanelLoader";

export function AuthRouteLoader({ label }: { label: string }) {
    return (
        <div className="grid min-h-dvh place-items-center bg-[#FAF6EE] bg-[radial-gradient(#d3cbbe_1.2px,transparent_1.2px)] [background-size:18px_18px] p-4">
            <WorkspacePanelLoader label={label} />
        </div>
    );
}
