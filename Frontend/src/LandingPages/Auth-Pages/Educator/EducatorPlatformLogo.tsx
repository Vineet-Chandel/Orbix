import type { EducatorPlatform } from "../../../../../shared/educatorPlatforms";
import { getPlatformIcon } from "../../../utils/platformLinks";

export function EducatorPlatformLogo({ platform, className }: { platform: EducatorPlatform; className: string }) {
    return <span aria-hidden="true" className="inline-flex">{getPlatformIcon(platform, className)}</span>;
}
