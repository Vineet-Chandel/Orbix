// Frontend/src/app/Club/TeamWorkspace/utils/workspaceHelpers.ts
import type {
    MemberCapabilityResolution,
    TeamWorkspace,
    WorkspaceMember,
} from "../../../../types/workspace";

export type NormalizedManagerPerms = Record<string, boolean>;

/**
 * Normalizes `workspace.managerPermissions` across legacy array lists and JSON maps.
 */
export function normalizeManagerPermissions(raw: unknown): NormalizedManagerPerms {
    if (!raw) return {};
    if (Array.isArray(raw)) {
        return raw.reduce<NormalizedManagerPerms>((acc, item) => {
            if (typeof item === "string" && item.trim()) {
                acc[item] = true;
            }
            return acc;
        }, {});
    }
    if (typeof raw === "object") {
        const res: NormalizedManagerPerms = {};
        for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
            res[key] = Boolean(value);
        }
        return res;
    }
    return {};
}

export interface ResolvedActorFlags {
    effectiveIsClubContext: boolean;
    isOwner: boolean;
    isAdmin: boolean;
    isWorkspaceManager: boolean;
    canManageChannels: boolean;
    canInviteMembers: boolean;
    canManageMembers: boolean;
    canManageRoles: boolean;
    canCreateTasks: boolean;
    canViewRolesTab: boolean;
}

/**
 * Resolves unified frontend permission flags from backend `capabilities` and loaded workspace context.
 */
export function resolveActorFlags(params: {
    workspace: TeamWorkspace | null;
    currentMember: WorkspaceMember | null;
    capabilities: MemberCapabilityResolution | null;
    isClubContext: boolean;
}): ResolvedActorFlags {
    const { workspace, currentMember, capabilities, isClubContext } = params;
    const effectiveIsClubContext = Boolean(isClubContext || capabilities?.isClubAccount);
    const actorRank = currentMember?.role?.rank ?? 0;

    const isOwner = Boolean(
        effectiveIsClubContext ||
            currentMember?.role?.slug === "owner" ||
            actorRank === 1000 ||
            capabilities?.isOwner
    );

    const isAdmin = Boolean(
        effectiveIsClubContext || isOwner || actorRank >= 800 || capabilities?.isAdmin
    );

    const isWorkspaceManager = Boolean(
        !effectiveIsClubContext &&
            workspace &&
            ((workspace.managerUserId && workspace.managerUserId === currentMember?.userId) ||
                capabilities?.isWorkspaceManager)
    );

    const mgrPerms = normalizeManagerPermissions(workspace?.managerPermissions);

    const canManageChannels = Boolean(
        isAdmin ||
            (isWorkspaceManager && mgrPerms.can_manage_channels) ||
            capabilities?.capabilities.channels.manage
    );

    const canInviteMembers = Boolean(
        capabilities
            ? capabilities.capabilities.members.invite
            : isAdmin || (isWorkspaceManager && (mgrPerms.can_invite_members || mgrPerms.can_manage_members))
    );

    const canManageMembers = Boolean(
        capabilities
            ? capabilities.capabilities.members.manage
            : isAdmin || (isWorkspaceManager && mgrPerms.can_manage_members)
    );

    const canManageRoles = Boolean(
        capabilities
            ? capabilities.capabilities.roles.assign || capabilities.capabilities.roles.manage
            : canManageMembers
    );

    const canCreateTasks = Boolean(
        capabilities
            ? capabilities.capabilities.tasks.create
            : isAdmin || isWorkspaceManager || currentMember?.role?.permissions?.includes("tasks:create")
    );

    const canViewRolesTab = Boolean(
        capabilities ? capabilities.navigation.canViewRoles : isAdmin
    );

    return {
        effectiveIsClubContext,
        isOwner,
        isAdmin,
        isWorkspaceManager,
        canManageChannels,
        canInviteMembers,
        canManageMembers,
        canManageRoles,
        canCreateTasks,
        canViewRolesTab,
    };
}

/**
 * Picks the safest accessible task destination section for overview cards/links.
 */
export function resolveAccessibleTaskSection(params: {
    isClubContext: boolean;
    capabilities?: MemberCapabilityResolution | null;
    isAdmin: boolean;
}): "all-tasks" | "my-tasks" | null {
    const { isClubContext, capabilities, isAdmin } = params;
    const canViewAll = isAdmin || Boolean(capabilities ? capabilities.navigation.canViewAllTasks : true);
    if (canViewAll) return "all-tasks";
    if (!isClubContext && (capabilities ? capabilities.navigation.canViewMyTasks : true)) {
        return "my-tasks";
    }
    return null;
}

/**
 * Checks if a workspace section is allowed by backend navigation capabilities.
 */
export function isWorkspaceSectionAllowed(params: {
    section: string;
    capabilities: MemberCapabilityResolution | null;
    isClubContext: boolean;
}): boolean {
    const { section, capabilities, isClubContext } = params;
    if (isClubContext && section === "my-tasks") return false;
    if (!capabilities) return true;
    return capabilities.navigation.allowedTabs.includes(section);
}
