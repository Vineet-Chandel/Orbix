import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
    normalizeManagerPermissions,
    resolveActorFlags,
    resolveAccessibleTaskSection,
    isWorkspaceSectionAllowed,
} from "./workspaceHelpers";
import type {
    MemberCapabilityResolution,
    TeamWorkspace,
    WorkspaceMember,
} from "../../../../types/workspace";

const baseWorkspace: TeamWorkspace = {
    id: "ws-1",
    clubId: "club-1",
    ownerId: "owner-1",
    managerUserId: "mgr-1",
    managerAppointedAt: null,
    managerPermissions: { can_invite_members: true, can_manage_channels: false },
    name: "Orbix Workspace",
    slug: "orbix-ws",
    description: null,
    iconUrl: null,
    workspaceStatus: "active",
    schemaVersion: 1,
    settings: {},
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
};

const baseMember: WorkspaceMember = {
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
    role: {
        id: "role-member",
        workspaceId: "ws-1",
        name: "Member",
        slug: "member",
        description: null,
        rank: 200,
        isSystem: true,
        color: "#16a34a",
        permissions: ["messages:send"],
        createdAt: "2026-01-01T00:00:00Z",
        updatedAt: "2026-01-01T00:00:00Z",
    },
};

function makeCaps(overrides: Partial<MemberCapabilityResolution> = {}): MemberCapabilityResolution {
    return {
        workspaceId: "ws-1",
        userId: "user-1",
        effectiveRole: {
            id: "role-member",
            name: "Member",
            slug: "member",
            rank: 200,
            isSystem: true,
            color: "#16a34a",
        },
        highestRank: 200,
        highestManageableRank: 199,
        isOwner: false,
        isAdmin: false,
        isClubAccount: false,
        isWorkspaceManager: false,
        leadDepartmentIds: [],
        memberDepartmentIds: [],
        effectivePermissions: ["messages:send"],
        capabilities: {
            workspace: { view: true, manageSettings: false, manageRoles: false, viewAuditLogs: false },
            departments: {
                viewAll: false,
                viewAssigned: true,
                create: false,
                manageAll: false,
                manageAssigned: false,
                manageMembers: false,
                manageableDepartmentIds: [],
                memberDepartmentIds: [],
            },
            members: { view: true, invite: false, manage: false, assignRole: false, highestManageableRank: 199 },
            roles: { view: true, create: false, manage: false, assign: false },
            channels: { view: true, create: false, manage: false, managePermissions: false, sendMessages: true, moderate: false },
            tasks: {
                viewAll: false,
                viewAssigned: true,
                create: false,
                assign: false,
                review: false,
                approve: false,
                delete: false,
                manageableDepartmentIds: [],
            },
            assets: { view: true, upload: false, download: true, manage: false },
            audit: { view: false },
            recognition: { view: true, award: false, reverse: false, managePolicy: false, manageBudgets: false },
        },
        navigation: {
            canViewOverview: true,
            canViewDepartments: true,
            canViewMembers: true,
            canViewInvitations: false,
            canViewRoles: false,
            canViewChannels: true,
            canViewAllTasks: false,
            canViewMyTasks: true,
            canViewResources: true,
            canViewRecognition: true,
            canAwardRecognition: false,
            canViewActivity: true,
            canViewAuditLogs: false,
            canViewHistory: true,
            canExportHistory: false,
            canViewSettings: false,
            allowedTabs: ["overview", "announcements", "departments", "roster", "channels", "my-tasks", "resources", "recognition", "history"],
        },
        ...overrides,
    };
}

describe("TeamWorkspace helpers", () => {
    it("normalizes array and map managerPermissions", () => {
        assert.deepEqual(normalizeManagerPermissions(["can_invite_members"]), { can_invite_members: true });
        assert.deepEqual(normalizeManagerPermissions({ can_manage_members: 1, can_manage_settings: 0 }), {
            can_manage_members: true,
            can_manage_settings: false,
        });
    });

    it("hides roles tab and routes regular members to my-tasks cleanly", () => {
        const caps = makeCaps();
        const flags = resolveActorFlags({
            workspace: baseWorkspace,
            currentMember: baseMember,
            capabilities: caps,
            isClubContext: false,
        });

        assert.equal(flags.canViewRolesTab, false);
        assert.equal(flags.canCreateTasks, false);
        assert.equal(resolveAccessibleTaskSection({ isClubContext: false, capabilities: caps, isAdmin: false }), "my-tasks");
        assert.equal(isWorkspaceSectionAllowed({ section: "roles", capabilities: caps, isClubContext: false }), false);
    });

    it("blocks my-tasks in club context even if present", () => {
        const caps = makeCaps({
            isClubAccount: true,
            isOwner: true,
            isAdmin: true,
            navigation: { ...makeCaps().navigation, canViewAllTasks: true, canViewMyTasks: false, allowedTabs: ["overview", "all-tasks"] },
        });
        assert.equal(isWorkspaceSectionAllowed({ section: "my-tasks", capabilities: caps, isClubContext: true }), false);
        assert.equal(resolveAccessibleTaskSection({ isClubContext: true, capabilities: caps, isAdmin: true }), "all-tasks");
    });

    it("aligns canCreateTasks with capabilities.tasks.create rather than channel management", () => {
        const caps = makeCaps();
        caps.capabilities.channels.manage = true;
        caps.capabilities.tasks.create = false;

        const flags = resolveActorFlags({
            workspace: baseWorkspace,
            currentMember: baseMember,
            capabilities: caps,
            isClubContext: false,
        });
        assert.equal(flags.canManageChannels, true);
        assert.equal(flags.canCreateTasks, false);
    });
});
