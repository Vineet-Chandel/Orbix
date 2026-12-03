import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
    normalizeManagerPermissions,
    canManageWorkspaceInvitations,
    canManageWorkspaceMembers,
    canManageDepartmentAction,
    canCreateWorkspaceTasks,
} from "./workspacePermissionUtils.js";
import type { WorkspaceContext } from "../../types/workspaceTypes.js";

function makeCtx(overrides: Partial<WorkspaceContext> = {}): WorkspaceContext {
    return {
        workspace: {
            id: "ws-1",
            clubId: "club-1",
            ownerId: "owner-1",
            managerUserId: null,
            managerAppointedAt: null,
            managerPermissions: {},
            name: "Orbix Club Workspace",
            slug: "orbix-club-ws",
            description: null,
            iconUrl: null,
            workspaceStatus: "active",
            schemaVersion: 1,
            settings: {},
            createdAt: "2026-01-01T00:00:00Z",
            updatedAt: "2026-01-01T00:00:00Z",
        },
        member: {
            id: "mem-1",
            workspaceId: "ws-1",
            userId: "user-1",
            clubMembershipId: null,
            departmentId: null,
            roleId: "role-member",
            roleTitle: "Member",
            membershipStatus: "active",
            isSuspended: false,
            suspendedAt: null,
            suspendedReason: null,
            suspendedBy: null,
            invitedBy: null,
            joinedAt: "2026-01-01T00:00:00Z",
            lastActiveAt: null,
            customPermissions: {},
            createdAt: "2026-01-01T00:00:00Z",
            updatedAt: "2026-01-01T00:00:00Z",
        },
        permissions: [],
        isOwner: false,
        isAdmin: false,
        isClubAccount: false,
        isWorkspaceManager: false,
        leadDepartmentIds: [],
        ...overrides,
    };
}

describe("workspacePermissionUtils", () => {
    it("normalizes array, object, and empty managerPermissions safely", () => {
        assert.deepEqual(normalizeManagerPermissions(null), {});
        assert.deepEqual(normalizeManagerPermissions(undefined), {});
        assert.deepEqual(normalizeManagerPermissions(["can_invite_members", "can_manage_channels"]), {
            can_invite_members: true,
            can_manage_channels: true,
        });
        assert.deepEqual(normalizeManagerPermissions({ can_manage_members: true, can_manage_settings: 0 }), {
            can_manage_members: true,
            can_manage_settings: false,
        });
    });

    it("evaluates invitation permissions for managers, admins, and invite-permitted members", () => {
        const plainMember = makeCtx({ permissions: ["messages:send"] });
        assert.equal(canManageWorkspaceInvitations(plainMember), false);

        const inviteOnlyMgr = makeCtx({
            isWorkspaceManager: true,
            workspace: { ...makeCtx().workspace, managerPermissions: { can_invite_members: true } },
        });
        assert.equal(canManageWorkspaceInvitations(inviteOnlyMgr), true);

        const arrayMgr = makeCtx({
            isWorkspaceManager: true,
            workspace: { ...makeCtx().workspace, managerPermissions: ["can_invite_members"] as any },
        });
        assert.equal(canManageWorkspaceInvitations(arrayMgr), true);

        const nonInviteMgr = makeCtx({
            isWorkspaceManager: true,
            workspace: { ...makeCtx().workspace, managerPermissions: { can_manage_channels: true } },
        });
        assert.equal(canManageWorkspaceInvitations(nonInviteMgr), false);

        const roleInviter = makeCtx({ permissions: ["members:invite"] });
        assert.equal(canManageWorkspaceInvitations(roleInviter), true);
    });

    it("enforces member management authorization across object and array managerPermissions", () => {
        const deptLead = makeCtx({ leadDepartmentIds: ["dept-1"] });
        assert.equal(canManageWorkspaceMembers(deptLead), false);

        const mgrWithoutPerm = makeCtx({
            isWorkspaceManager: true,
            workspace: { ...makeCtx().workspace, managerPermissions: { can_invite_members: true } },
        });
        assert.equal(canManageWorkspaceMembers(mgrWithoutPerm), false);

        const mgrWithArrayPerm = makeCtx({
            isWorkspaceManager: true,
            workspace: { ...makeCtx().workspace, managerPermissions: ["can_manage_members"] as any },
        });
        assert.equal(canManageWorkspaceMembers(mgrWithArrayPerm), true);
    });

    it("checks department management and lead scoping accurately", () => {
        const deptLead = makeCtx({
            member: { ...makeCtx().member, userId: "lead-1" },
            leadDepartmentIds: ["dept-tech"],
        });

        assert.equal(canManageDepartmentAction(deptLead, "create"), false);
        assert.equal(
            canManageDepartmentAction(deptLead, "manage", {
                departmentId: "dept-tech",
                actorUserId: "lead-1",
            }),
            true
        );
        assert.equal(
            canManageDepartmentAction(deptLead, "manage_members", {
                departmentId: "dept-design",
                departmentCoLeadUserIds: ["lead-1"],
                actorUserId: "lead-1",
            }),
            true
        );
        assert.equal(
            canManageDepartmentAction(deptLead, "manage", {
                departmentId: "dept-other",
                actorUserId: "lead-1",
            }),
            false
        );

        const unauthorizedMgr = makeCtx({
            isWorkspaceManager: true,
            workspace: { ...makeCtx().workspace, managerPermissions: { can_manage_departments: false } },
        });
        assert.equal(canManageDepartmentAction(unauthorizedMgr, "create"), false);
        assert.equal(canManageDepartmentAction(unauthorizedMgr, "manage"), false);
    });

    it("honors restrictTaskCreationToLeads while allowing leads and admins", () => {
        const restrictedSettings = { ...makeCtx().workspace, settings: { restrictTaskCreationToLeads: true } };

        const normalMember = makeCtx({
            workspace: restrictedSettings,
            permissions: ["tasks:create"],
        });
        assert.equal(canCreateWorkspaceTasks(normalMember), false);

        const deptLead = makeCtx({
            workspace: restrictedSettings,
            leadDepartmentIds: ["dept-1"],
        });
        assert.equal(canCreateWorkspaceTasks(deptLead, "dept-1"), true);

        const unrestrictedMember = makeCtx({
            permissions: ["tasks:create"],
        });
        assert.equal(canCreateWorkspaceTasks(unrestrictedMember), true);
    });
});
