// Backend/src/middlewares/staff.middleware.ts
import type { Request, Response, NextFunction } from "express";
import { query } from "../database/client.js";

/**
 * Server-side staff/admin allowlist.
 */
export const getStaffAllowlist = (): string[] => {
    const raw = process.env.ORBIX_STAFF_EMAILS || "";
    return raw
        .split(",")
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean);
};

export type StaffRole =
    | "super_admin"
    | "platform_admin"
    | "moderation_admin"
    | "operations_admin"
    | "support_admin"
    | "support_agent"
    | "reviewer"
    | "user";

/**
 * Resolve staff role for authenticated user
 */
export async function resolveUserStaffRole(userId: string, email?: string): Promise<StaffRole> {
    const cleanEmail = (email || "").toLowerCase().trim();
    const allowlist = getStaffAllowlist();
    if (cleanEmail && allowlist.includes(cleanEmail)) {
        return "super_admin";
    }

    try {
        const res = await query(
            `SELECT staff_role, account_type FROM users WHERE id = $1 LIMIT 1;`,
            [userId]
        );
        const row = res.rows[0];
        if (!row) return "user";

        if (row.account_type === "admin") {
            return "super_admin";
        }

        if (row.staff_role && row.staff_role !== "user") {
            return row.staff_role as StaffRole;
        }

        return "user";
    } catch {
        return "user";
    }
}

function createStaffRoleGuard(
    allowedRoles: readonly StaffRole[] | "any_staff",
    forbiddenMessage: string,
    options: { rejectClubAccount?: boolean } = {}
) {
    return async (req: Request, res: Response, next: NextFunction) => {
        if (!req.user || !req.user.id) {
            return res.status(401).json({
                success: false,
                message: "Authentication required.",
            });
        }

        if (options.rejectClubAccount) {
            const accountType = (req.user as any).accountType || (req.user as any).account_type || "personal";
            if (accountType === "club") {
                return res.status(403).json({
                    success: false,
                    message: forbiddenMessage,
                });
            }
        }

        const email = (req.user.gmail || req.user.email || "").toLowerCase();
        const role = await resolveUserStaffRole(req.user.id, email);
        const permitted = allowedRoles === "any_staff" ? role !== "user" : allowedRoles.includes(role);

        if (!permitted) {
            return res.status(403).json({
                success: false,
                message: forbiddenMessage,
            });
        }

        (req as any).staffRole = role;
        return next();
    };
}

/**
 * Middleware: Require any authorized Orbix staff or administrator.
 */
export const requireStaff = createStaffRoleGuard(
    "any_staff",
    "Access forbidden: authorized Orbix staff/administrators only."
);

/**
 * Middleware: Require support staff role (Support Agent, Support Admin, or higher).
 */
export const requireSupportStaff = createStaffRoleGuard(
    ["super_admin", "platform_admin", "operations_admin", "support_admin", "support_agent", "reviewer"],
    "Access forbidden: authorized support staff only."
);

/**
 * Middleware: Require Account Governance / Moderation Admin privilege.
 */
export const requireGovernanceAdmin = createStaffRoleGuard(
    ["super_admin", "platform_admin", "moderation_admin", "operations_admin"],
    "Access forbidden: account governance administrator privileges required."
);

/**
 * Middleware: Require Platform / Email Operations Administrator privilege (deny-by-default).
 * Standard personal accounts, club portal accounts, reviewers, and support agents are denied.
 */
export const requireOperationsAdmin = createStaffRoleGuard(
    ["super_admin", "platform_admin", "operations_admin"],
    "Access forbidden: platform operations administrator privileges required.",
    { rejectClubAccount: true }
);
