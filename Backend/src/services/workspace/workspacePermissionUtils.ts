// Backend/src/services/workspace/workspacePermissionUtils.ts
import type { WorkspaceContext } from "../../types/workspaceTypes.js";

export type NormalizedManagerPermissions = Record<string, boolean>;

/**
 * Normalizes `workspace.managerPermissions`, which may be persisted either as
 * a JSON object map (`{ can_manage_members: true }`) or an array of keys
 * (`["can_manage_members"]`).
 */
export function normalizeManagerPermissions(raw: unknown): NormalizedManagerPermissions {
    if (!raw) return {};
    if (Array.isArray(raw)) {
        const result: NormalizedManagerPermissions = {};
        for (const key of raw) {
            if (typeof key === "string" && key.trim()) {
                result[key] = true;
            }
        }
        return result;
    }
    if (typeof raw === "object") {
        const result: NormalizedManagerPermissions = {};
        for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
            result[key] = Boolean(val);
        }
        return result;
    }
    return {};
}

export function hasWorkspacePermission(ctx: Pick<WorkspaceContext, "isOwner" | "permissions">, perm: string): boolean {
    if (ctx.isOwner || ctx.permissions.includes("*")) return true;
    return ctx.permissions.includes(perm);
}

/**
 * Checks whether an actor can create or revoke workspace invitations.
 */
export function canManageWorkspaceInvitations(ctx: WorkspaceContext): boolean {
    if (ctx.isClubAccount || ctx.isOwner || ctx.isAdmin || ctx.permissions.includes("*")) {
        return true;
    }
    if (ctx.permissions.includes("members:invite")) {
        return true;
    }
    if (ctx.isWorkspaceManager) {
        const mgrPerms = normalizeManagerPermissions(ctx.workspace.managerPermissions);
        return Boolean(mgrPerms.can_invite_members || mgrPerms.can_manage_members);
    }
    return false;
}

/**
 * Checks whether an actor can manage member roles, removals, or suspensions.
 */
export function canManageWorkspaceMembers(ctx: WorkspaceContext): boolean {
    if (ctx.isClubAccount || ctx.isOwner || ctx.isAdmin || ctx.permissions.includes("*")) {
        return true;
    }
    if (ctx.permissions.includes("members:remove") || ctx.permissions.includes("members:assign_role")) {
        return true;
    }
    if (ctx.isWorkspaceManager) {
        const mgrPerms = normalizeManagerPermissions(ctx.workspace.managerPermissions);
        return Boolean(mgrPerms.can_manage_members);
    }
    return false;
}

/**
 * Checks whether an actor can create/edit/reorder/archive departments globally
 * or manage a specific department as lead/co-lead.
 */
export function canManageDepartmentAction(
    ctx: WorkspaceContext,
    action: "create" | "manage" | "delete" | "manage_members",
    options?: {
        departmentId?: string;
        departmentLeadUserId?: string | null;
        departmentCoLeadUserIds?: string[];
        actorUserId?: string;
    }
): boolean {
    if (ctx.isClubAccount || ctx.isOwner || ctx.isAdmin || ctx.permissions.includes("*")) {
        return true;
    }
    if (ctx.isWorkspaceManager) {
        const mgrPerms = normalizeManagerPermissions(ctx.workspace.managerPermissions);
        if (mgrPerms.can_manage_departments) {
            return true;
        }
    }

    if (action === "create" && ctx.permissions.includes("departments:create")) {
        return true;
    }
    if (action === "manage" && ctx.permissions.includes("departments:manage")) {
        return true;
    }
    if (action === "delete" && ctx.permissions.includes("departments:delete")) {
        return true;
    }
    if (
        action === "manage_members" &&
        (ctx.permissions.includes("departments:manage") || ctx.permissions.includes("departments:manage_members"))
    ) {
        return true;
    }

    // Department lead / co-lead scoped authority for edit and member operations
    if (options && (action === "manage" || action === "manage_members")) {
        const { departmentId, departmentLeadUserId, departmentCoLeadUserIds, actorUserId } = options;
        const isExplicitLead =
            Boolean(actorUserId && departmentLeadUserId === actorUserId) ||
            Boolean(actorUserId && departmentCoLeadUserIds?.includes(actorUserId)) ||
            Boolean(departmentId && ctx.leadDepartmentIds?.includes(departmentId));
        if (isExplicitLead) {
            return true;
        }
    }

    return false;
}

/**
 * Checks whether an actor can create tasks, honoring workspace-level
 * `restrictTaskCreationToLeads` when configured.
 */
export function canCreateWorkspaceTasks(ctx: WorkspaceContext, departmentId?: string | null): boolean {
    if (ctx.isClubAccount || ctx.isOwner || ctx.isAdmin || ctx.isWorkspaceManager || ctx.permissions.includes("*")) {
        return true;
    }

    const isLeadAnywhere = (ctx.leadDepartmentIds?.length || 0) > 0;
    const isTargetDeptLead = Boolean(departmentId && ctx.leadDepartmentIds?.includes(departmentId));
    if (isTargetDeptLead) {
        return true;
    }

    if (ctx.workspace.settings?.restrictTaskCreationToLeads) {
        return isLeadAnywhere;
    }

    return ctx.permissions.includes("tasks:create") || isLeadAnywhere;
}
