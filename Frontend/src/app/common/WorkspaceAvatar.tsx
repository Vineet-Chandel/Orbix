import { UserRound } from "lucide-react";
import { useState } from "react";
import { DEFAULT_AVATAR_URL } from "../../utils/avatarConstants";

const ring =
    "conic-gradient(from -75deg, #C084FC 0deg 98deg, #000 98deg 103deg, #38BDF8 103deg 190deg, #000 190deg 195deg, #ff80d7 195deg 355deg, #000 355deg 360deg)";

export function WorkspaceAvatar({ src, mobile = false }: { src?: string | null; mobile?: boolean }) {
    const [failedSrc, setFailedSrc] = useState<string>();
    const image = src && src === failedSrc ? DEFAULT_AVATAR_URL : src;
    const [fallbackFailed, setFallbackFailed] = useState(false);

    return (
        <span
            aria-hidden="true"
            className={`relative block shrink-0 ${mobile ? "size-7 sm:size-8" : "size-12 sm:size-[50px]"}`}
        >
            <span className="absolute inset-0 rounded-full" style={{ background: ring, padding: mobile ? 1.5 : 2.5 }}>
                <span
                    className={`flex size-full items-center justify-center rounded-full bg-black ${mobile ? "p-px" : "p-0.5"}`}
                >
                    {image && (image !== DEFAULT_AVATAR_URL || !fallbackFailed) ? (
                        <img
                            src={image}
                            alt=""
                            referrerPolicy="no-referrer"
                            className="size-full rounded-full object-cover"
                            onError={() => {
                                if (image === DEFAULT_AVATAR_URL) setFallbackFailed(true);
                                else setFailedSrc(image);
                            }}
                        />
                    ) : (
                        <UserRound className={`text-[#a2ff86] ${mobile ? "size-4" : "size-6"}`} />
                    )}
                </span>
            </span>
        </span>
    );
}
