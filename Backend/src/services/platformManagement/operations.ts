import { createHash } from 'node:crypto';
import type { PoolClient } from 'pg';
import { getAdminAuthConfig } from '../adminAuth/adminConfig.js';
import { decryptMfaSecret, verifyTotpCode } from '../adminAuth/adminMfaService.js';
import { verifyAdminPassword } from '../adminAuth/adminPasswordService.js';
import { generateOpaqueAdminToken, hashOpaqueAdminToken, type ValidatedAdminSession } from '../adminAuth/adminSessionService.js';
import { ManagementError, type ActionInput, type Detail, type Domain } from './types.js';

export interface ActionTarget {
    module: string;
    id: string;
    action: string;
    version: string;
}

export function readTarget(module: string, id: string, action: unknown, version: unknown): ActionTarget {
    if (typeof action !== 'string' || !/^[a-z][a-z0-9-]{0,63}$/.test(action) ||
        typeof version !== 'string' || version.length < 1 || version.length > 240 || /[\u0000-\u001f]/.test(version)) {
        throw new ManagementError(400, 'Select a supported operation and review the current record.');
    }
    return { module, id, action, version };
}

export function readActionInput(body: Record<string, unknown>, target: ActionTarget, adminId: string) {
    const { proof, confirmation, reason, checklist = [] } = body;
    if (typeof proof !== 'string' || !/^[a-zA-Z0-9_-]{43}$/.test(proof) || confirmation !== target.id ||
        typeof reason !== 'string' || /[\u0000-\u001f\u007f]/.test(reason) || reason.trim().length < 5 || reason.length > 240 ||
        !Array.isArray(checklist) || checklist.length > 24 ||
        checklist.some((item: unknown) => typeof item !== 'string' || !item || item.length > 240)) {
        throw new ManagementError(400, 'Provide a reason, review checklist, confirmation ID and current operation authorization.');
    }
    const input: ActionInput = { version: target.version, reason: reason.trim(), adminId, checklist };
    return { proof, input, requestHash: createHash('sha256').update(JSON.stringify(input)).digest('hex') };
}

export function addManagementActions(detail: Detail): Detail {
    return {
        ...detail,
        actions: [...detail.actions, {
            id: 'add-internal-note', label: 'Add internal note',
            impact: 'Adds the reason text to this record’s administrative history. The note is visible to administrators.',
        }],
    };
}

export function validateCurrentAction(detail: Detail | null, target: ActionTarget) {
    if (!detail) throw new ManagementError(404, 'Record unavailable.');
    if (detail.version !== target.version) throw new ManagementError(409, 'This record changed. Refresh before reviewing it again.');
    const action = addManagementActions(detail).actions.find((item) => item.id === target.action);
    if (!action) throw new ManagementError(409, 'This operation is unavailable for the current record.');
    return action;
}

interface SessionSecurity {
    password_hash: string;
    encrypted_secret: string;
    key_version: number;
}

export async function lockCurrentSession(db: PoolClient, session: ValidatedAdminSession, reauth = false): Promise<SessionSecurity> {
    const { rows } = await db.query<SessionSecurity>(`
        SELECT a.password_hash, m.encrypted_secret, m.key_version
        FROM orbix_admin.admin_accounts a
        JOIN orbix_admin.admin_sessions s ON s.admin_id = a.id
        JOIN orbix_admin.admin_mfa m ON m.admin_id = a.id
        WHERE s.id = $1 AND a.id = $2 AND s.revoked_at IS NULL
          AND s.expires_at > clock_timestamp()
          AND s.last_activity_at > clock_timestamp() - $3::int * interval '1 second'
          AND s.created_at >= GREATEST(a.password_changed_at, a.credentials_invalidated_at)
          AND a.is_active AND a.disabled_at IS NULL AND NOT a.must_change_password
          AND m.is_enrolled AND m.encrypted_secret IS NOT NULL
        FOR SHARE OF a, s
        ${reauth ? 'FOR NO KEY UPDATE OF m' : 'FOR SHARE OF m'}
    `, [session.sessionId, session.adminId, getAdminAuthConfig().sessionIdleTimeoutSeconds]);
    if (!rows[0]) throw new ManagementError(401, 'Administrator authentication required.');
    return rows[0];
}

export async function issueOperationProof(
    db: PoolClient,
    session: ValidatedAdminSession,
    target: ActionTarget,
    password: unknown,
    code: unknown,
): Promise<string> {
    if (typeof password !== 'string' || !password || password.length > 256 ||
        typeof code !== 'string' || !/^\d{6}$/.test(code)) {
        throw new ManagementError(400, 'Enter your administrator password and six-digit authenticator code.');
    }
    const row = await lockCurrentSession(db, session, true);
    const passwordResult = await verifyAdminPassword(row.password_hash, password);
    if (!passwordResult.verified) throw new ManagementError(403, 'Administrator reauthentication failed.');
    const secret = decryptMfaSecret(row.encrypted_secret, session.adminId, row.key_version).secret;
    const verified = verifyTotpCode(secret, code);
    if (!verified.valid) throw new ManagementError(403, 'Administrator reauthentication failed.');
    const consumed = await db.query(`
        UPDATE orbix_admin.admin_mfa
        SET last_accepted_step = $2, updated_at = now()
        WHERE admin_id = $1 AND $2::bigint > COALESCE(last_accepted_step, -1)
    `, [session.adminId, verified.acceptedStep]);
    if (consumed.rowCount !== 1) throw new ManagementError(403, 'Wait for the next authenticator code and try again.');

    await db.query(`DELETE FROM orbix_admin.management_action_proofs WHERE proof_hash IN (
        SELECT proof_hash FROM orbix_admin.management_action_proofs
        WHERE expires_at <= now() ORDER BY expires_at LIMIT 500 FOR UPDATE SKIP LOCKED
    )`);
    const proof = generateOpaqueAdminToken();
    await db.query(`
        INSERT INTO orbix_admin.management_action_proofs (proof_hash, session_id, module, target_id, action, entity_version)
        VALUES ($1, $2, $3, $4, $5, $6)
    `, [hashOpaqueAdminToken(proof), session.sessionId, target.module, target.id, target.action, target.version]);
    return proof;
}

export async function performManagementAction(
    db: PoolClient,
    domain: Domain,
    session: ValidatedAdminSession,
    target: ActionTarget,
    command: ReturnType<typeof readActionInput>,
    audit: (previousState: string, resultingState: string, impact: string) => Promise<void>,
) {
    await lockCurrentSession(db, session);
    const hash = hashOpaqueAdminToken(command.proof);
    const { rows } = await db.query<{ result: string | null; request_hash: string | null }>(`
        SELECT result, request_hash FROM orbix_admin.management_action_proofs
        WHERE proof_hash = $1 AND session_id = $2 AND module = $3 AND target_id = $4
          AND action = $5 AND entity_version = $6 AND expires_at > clock_timestamp()
        FOR UPDATE
    `, [hash, session.sessionId, target.module, target.id, target.action, target.version]);
    const authorization = rows[0];
    if (!authorization) throw new ManagementError(403, 'Reauthenticate to authorize this operation.');
    if (authorization.request_hash !== null) {
        if (authorization.request_hash !== command.requestHash) {
            throw new ManagementError(409, 'This operation authorization has already been used.');
        }
        return { message: authorization.result, repeated: true };
    }

    const current = await domain.detail(db, target.id);
    const available = validateCurrentAction(current, target);
    if (available.checklist?.some((item) => !command.input.checklist.includes(item))) {
        throw new ManagementError(400, 'Complete the required review checklist.');
    }

    let message = 'Internal note added.';
    let resultingState = current!.status;
    if (target.action !== 'add-internal-note') {
        if (!domain.act) throw new ManagementError(409, 'This operation is unavailable.');
        message = await domain.act(db, target.id, target.action, command.input);
        resultingState = (await domain.detail(db, target.id))?.status ?? 'Unavailable';
    }
    await audit(current!.status, resultingState, available.impact);
    await db.query('UPDATE orbix_admin.management_action_proofs SET request_hash = $2, result = $3 WHERE proof_hash = $1',
        [hash, command.requestHash, message]);
    return { message, repeated: false };
}
