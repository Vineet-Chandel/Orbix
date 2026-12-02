import { createContext } from "react";
import { useLocation } from "react-router-dom";

export const NotesMobileSidebarContext = createContext<(() => void) | undefined>(undefined);

export function useProductNavigationState() {
    const { pathname, search } = useLocation();
    return { marketplaceFrom: pathname + search };
}
