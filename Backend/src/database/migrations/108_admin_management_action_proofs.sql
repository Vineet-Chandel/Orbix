BEGIN;

CREATE TABLE orbix_admin.management_action_proofs (
    proof_hash char(64) PRIMARY KEY,
    session_id uuid NOT NULL REFERENCES orbix_admin.admin_sessions(id) ON DELETE CASCADE,
    module text NOT NULL,
    target_id text NOT NULL,
    action text NOT NULL,
    entity_version text NOT NULL,
    expires_at timestamptz NOT NULL DEFAULT (now() + interval '2 minutes'),
    request_hash char(64),
    result text,
    CONSTRAINT management_proof_receipt CHECK ((request_hash IS NULL) = (result IS NULL))
);

CREATE INDEX management_action_proofs_expiry_idx
    ON orbix_admin.management_action_proofs (expires_at);

CREATE INDEX management_action_proofs_session_idx
    ON orbix_admin.management_action_proofs (session_id);

CREATE INDEX admin_audit_management_target_idx
    ON orbix_admin.admin_audit_logs ((metadata->>'module'), (metadata->>'targetId'), created_at DESC, id DESC)
    WHERE event_type = 'admin.management.action';

REVOKE ALL ON orbix_admin.management_action_proofs FROM PUBLIC;

COMMIT;
