import type { ExploreDeveloper } from "../../utils/profileApi";

export function DeveloperCardProfileButton({ candidate, onSelect }: {
    candidate: Pick<ExploreDeveloper, "username" | "displayName">;
    onSelect: (username: string) => void;
}) {
    return (
        <button
            type="button"
            aria-label={`Open profile for ${candidate.displayName}`}
            data-developer-profile={candidate.username}
            onClick={() => onSelect(candidate.username)}
            className="absolute inset-0 z-[1] cursor-pointer rounded-2xl focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-emerald-700"
        />
    );
}
