
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import dotenv from "dotenv";

const __clientFilename = fileURLToPath(import.meta.url);
const __clientDirname = path.dirname(__clientFilename);

// Robustly load Backend/.env regardless of CWD or execution context
const backendEnvPath = path.resolve(__clientDirname, "../../.env");
if (fs.existsSync(backendEnvPath)) {
    dotenv.config({ path: backendEnvPath });
} else {
    dotenv.config();
}

if (typeof process.loadEnvFile === 'function' && process.env.NODE_ENV !== 'test') {
    try {
        process.loadEnvFile();
    } catch { }
}
import pg from "pg";
import { performance } from "node:perf_hooks";
import { recordDatabaseQuery } from "../middlewares/apiPerformance.middleware.js";

const { Pool } = pg;

import {
    resolveDatabaseConfig,
    type ResolvedDatabaseConfig,
    sanitizeDatabaseError,
} from "./config.js";

// Centralized, fail-closed database identity validation
export const activeDbConfig: ResolvedDatabaseConfig = resolveDatabaseConfig();
const dbPoolMax = Number(process.env.DB_POOL_MAX || 20);
if (!Number.isInteger(dbPoolMax) || dbPoolMax < 1 || dbPoolMax > 100) {
    throw new Error("DB_POOL_MAX must be an integer between 1 and 100.");
}

const connectionTimeoutMillis = Number(process.env.DB_CONNECTION_TIMEOUT_MS || 30000);
const idleTimeoutMillis = Number(process.env.DB_IDLE_TIMEOUT_MS || 30000);

export const pool = new Pool({
    connectionString: activeDbConfig.connectionString,
    connectionTimeoutMillis,
    idleTimeoutMillis,
    max: dbPoolMax,
    keepAlive: true,
    keepAliveInitialDelayMillis: 5000,
    ssl: activeDbConfig.ssl,
});

// Detect unexpected errors on idle pooled connections.
pool.on("error", (error) => {
    console.error(
        "Unexpected PostgreSQL pool error:",
        sanitizeDatabaseError(error.message || String(error))
    );
});

export const testDatabaseConnection = async ({ connectionOnly = false } = {}) => {
    const start = performance.now();

    try {
        const result = await pool.query("SELECT NOW()");

        const durationMs = performance.now() - start;

        console.log("✅ Supabase PostgreSQL connected");
        console.log(
            "Query round-trip:",
            `${durationMs.toFixed(2)} ms`
        );
        console.log(
            "Database time:",
            result.rows[0].now
        );

        // Production schema changes belong in the migration/release step. Running
        // thousands of DDL statements on every web replica can lock live tables.
        const syncSchema = process.env.DB_SCHEMA_SYNC_ON_STARTUP === "true" ||
            (process.env.NODE_ENV !== "production" && process.env.DB_SCHEMA_SYNC_ON_STARTUP !== "false");
        if (connectionOnly || !syncSchema) return;

        // Ensure user_links table and profile columns exist
        await pool.query(`
            CREATE TABLE IF NOT EXISTS user_links (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                user_id UUID,
                username VARCHAR(100),
                portal VARCHAR(50) NOT NULL,
                portal_username VARCHAR(100) NOT NULL,
                link TEXT NOT NULL,
                raw_input TEXT,
                verified BOOLEAN DEFAULT true,
                display_name VARCHAR(150),
                avatar_url TEXT,
                stats JSONB DEFAULT '[]'::jsonb,
                is_public BOOLEAN DEFAULT true,
                last_sync_status VARCHAR(50) DEFAULT 'valid',
                last_sync_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
                created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
                CONSTRAINT unique_user_portal UNIQUE (username, portal)
            );
            ALTER TABLE user_links ADD COLUMN IF NOT EXISTS is_public BOOLEAN DEFAULT true;
            ALTER TABLE user_links ADD COLUMN IF NOT EXISTS last_sync_status VARCHAR(50) DEFAULT 'valid';
            ALTER TABLE user_links ADD COLUMN IF NOT EXISTS last_sync_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP;
            ALTER TABLE user_links ADD COLUMN IF NOT EXISTS last_error TEXT NULL;
            ALTER TABLE user_links ADD COLUMN IF NOT EXISTS snapshot JSONB DEFAULT '{}'::jsonb;
            ALTER TABLE user_links ADD COLUMN IF NOT EXISTS leaderboard_snapshot JSONB;
            ALTER TABLE user_links ADD COLUMN IF NOT EXISTS retry_count INT DEFAULT 0;
            CREATE INDEX IF NOT EXISTS idx_user_links_username ON user_links(username);
            CREATE INDEX IF NOT EXISTS idx_user_links_portal ON user_links(portal);
            CREATE INDEX IF NOT EXISTS idx_user_links_portal_handle ON user_links(portal, portal_username);

            -- Ensure user profile extension columns exist on users table
            ALTER TABLE users ADD COLUMN IF NOT EXISTS headline VARCHAR(255);
            ALTER TABLE users ADD COLUMN IF NOT EXISTS bio TEXT;
            ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_url TEXT DEFAULT 'https://res.cloudinary.com/dj0ivep44/image/upload/v1793017168/avatar_pasprg.png';
            ALTER TABLE users ALTER COLUMN avatar_url SET DEFAULT 'https://res.cloudinary.com/dj0ivep44/image/upload/v1793017168/avatar_pasprg.png';
            ALTER TABLE users ADD COLUMN IF NOT EXISTS cover_image_url TEXT;
            ALTER TABLE users ADD COLUMN IF NOT EXISTS website VARCHAR(255);
            ALTER TABLE users ADD COLUMN IF NOT EXISTS linkedin VARCHAR(255);
            ALTER TABLE users ADD COLUMN IF NOT EXISTS github VARCHAR(255);
            ALTER TABLE users ADD COLUMN IF NOT EXISTS custom_link VARCHAR(255);
            ALTER TABLE users ADD COLUMN IF NOT EXISTS location VARCHAR(150);
            ALTER TABLE users ADD COLUMN IF NOT EXISTS skills JSONB DEFAULT '[]'::jsonb;
            ALTER TABLE users ADD COLUMN IF NOT EXISTS links JSONB DEFAULT '[]'::jsonb;
            ALTER TABLE users ADD COLUMN IF NOT EXISTS is_public BOOLEAN DEFAULT true;
            ALTER TABLE users ADD COLUMN IF NOT EXISTS photo_url TEXT NULL;
            ALTER TABLE users ADD COLUMN IF NOT EXISTS photo_public_id TEXT NULL;
            ALTER TABLE users ADD COLUMN IF NOT EXISTS previous_photo_url TEXT NULL;
            ALTER TABLE users ADD COLUMN IF NOT EXISTS previous_photo_public_id TEXT NULL;
            ALTER TABLE users ADD COLUMN IF NOT EXISTS college VARCHAR(255) DEFAULT NULL;
            ALTER TABLE users ADD COLUMN IF NOT EXISTS college_updated_at TIMESTAMPTZ DEFAULT NULL;
            ALTER TABLE users ADD COLUMN IF NOT EXISTS orbix_score INT DEFAULT 0;
            ALTER TABLE users ADD COLUMN IF NOT EXISTS orbix_score_breakdown JSONB DEFAULT '{}'::jsonb;
            ALTER TABLE users ADD COLUMN IF NOT EXISTS orbix_score_version VARCHAR(20) DEFAULT 'v1.0.0';
            ALTER TABLE users ADD COLUMN IF NOT EXISTS orbix_score_updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP;
            ALTER TABLE users ADD COLUMN IF NOT EXISTS is_verified_coder BOOLEAN DEFAULT false;
            ALTER TABLE users ADD COLUMN IF NOT EXISTS streak INT DEFAULT 0;
            ALTER TABLE users ADD COLUMN IF NOT EXISTS total_solved INT DEFAULT 0;
            ALTER TABLE users ADD COLUMN IF NOT EXISTS total_contests INT DEFAULT 0;
            ALTER TABLE users ADD COLUMN IF NOT EXISTS platform_ratings JSONB DEFAULT '{}'::jsonb;
            ALTER TABLE users ADD COLUMN IF NOT EXISTS is_open_to_work BOOLEAN DEFAULT false;
            ALTER TABLE users ADD COLUMN IF NOT EXISTS is_hireable BOOLEAN DEFAULT false;
            ALTER TABLE users ADD COLUMN IF NOT EXISTS resume_url TEXT NULL;
            ALTER TABLE users ADD COLUMN IF NOT EXISTS resume_public_id TEXT NULL;
            ALTER TABLE users ADD COLUMN IF NOT EXISTS resume_filename VARCHAR(255) NULL;
            ALTER TABLE users ADD COLUMN IF NOT EXISTS resume_filesize INT NULL;
            ALTER TABLE users ADD COLUMN IF NOT EXISTS resume_updated_at TIMESTAMPTZ NULL;
            ALTER TABLE users ADD COLUMN IF NOT EXISTS is_resume_public BOOLEAN DEFAULT true;
            ALTER TABLE users ADD COLUMN IF NOT EXISTS resume_metadata JSONB DEFAULT '{}'::jsonb;
            ALTER TABLE users ADD COLUMN IF NOT EXISTS is_email_verified BOOLEAN DEFAULT false;
            ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified_at TIMESTAMPTZ NULL;
            ALTER TABLE users ADD COLUMN IF NOT EXISTS pending_email VARCHAR(255) NULL;
            ALTER TABLE users ADD COLUMN IF NOT EXISTS pending_email_operation_id UUID NULL;
            ALTER TABLE users ADD COLUMN IF NOT EXISTS username_updated_at TIMESTAMPTZ NULL;
            ALTER TABLE users ADD COLUMN IF NOT EXISTS phone VARCHAR(30) NULL;
            ALTER TABLE users ADD COLUMN IF NOT EXISTS roll_number VARCHAR(100) NULL;
            ALTER TABLE users ADD COLUMN IF NOT EXISTS department VARCHAR(100) NULL;
            ALTER TABLE users ADD COLUMN IF NOT EXISTS year_of_study VARCHAR(50) NULL;
            ALTER TABLE users ADD COLUMN IF NOT EXISTS phone_confirmed_at TIMESTAMPTZ NULL;
            ALTER TABLE users ADD COLUMN IF NOT EXISTS is_phone_verified BOOLEAN DEFAULT false;
            ALTER TABLE users ADD COLUMN IF NOT EXISTS phone_verified_at TIMESTAMPTZ NULL;
            ALTER TABLE users ADD COLUMN IF NOT EXISTS is_two_factor_enabled BOOLEAN DEFAULT false;
            ALTER TABLE users ADD COLUMN IF NOT EXISTS two_factor_enabled_at TIMESTAMPTZ NULL;
            ALTER TABLE users ALTER COLUMN password DROP NOT NULL;
            ALTER TABLE users ADD COLUMN IF NOT EXISTS google_id VARCHAR(255) NULL;
            ALTER TABLE users ADD COLUMN IF NOT EXISTS github_id VARCHAR(255) NULL;
            ALTER TABLE users ADD COLUMN IF NOT EXISTS auth_provider VARCHAR(50) DEFAULT 'local';
            CREATE UNIQUE INDEX IF NOT EXISTS idx_users_google_id ON users(google_id) WHERE google_id IS NOT NULL;
            CREATE UNIQUE INDEX IF NOT EXISTS idx_users_github_id ON users(github_id) WHERE github_id IS NOT NULL;
            CREATE UNIQUE INDEX IF NOT EXISTS idx_users_phone_unique ON users (LOWER(TRIM(phone))) WHERE phone IS NOT NULL AND TRIM(phone) != '';
            CREATE INDEX IF NOT EXISTS idx_users_two_factor ON users (is_two_factor_enabled) WHERE is_two_factor_enabled = true;
            CREATE INDEX IF NOT EXISTS idx_users_username ON users(username);
            CREATE INDEX IF NOT EXISTS idx_users_lower_username ON users(LOWER(username));
            CREATE INDEX IF NOT EXISTS idx_users_orbix_score ON users(orbix_score DESC, username ASC);
            CREATE INDEX IF NOT EXISTS idx_users_is_public ON users(is_public);

            -- Enforce strict personal user verification rule: verified strictly when email is verified via OTP
            UPDATE users
            SET is_verified_coder = COALESCE(is_email_verified, false)
            WHERE account_type IS NULL OR account_type = 'personal';

            UPDATE leaderboard_entries le
            SET is_verified = COALESCE(u.is_email_verified, false)
            FROM users u
            WHERE le.user_id = u.id;

            -- Ensure email verification OTP audit table exists
            CREATE TABLE IF NOT EXISTS email_verification_otps (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                user_id UUID NOT NULL,
                email VARCHAR(255) NOT NULL,
                otp_hash VARCHAR(64) NOT NULL,
                status VARCHAR(20) DEFAULT 'pending',
                attempts INT DEFAULT 0,
                ip_address VARCHAR(45),
                user_agent TEXT,
                expires_at TIMESTAMPTZ NOT NULL,
                verified_at TIMESTAMPTZ,
                created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
            );
            CREATE INDEX IF NOT EXISTS idx_email_verification_user ON email_verification_otps(user_id, status);
            CREATE INDEX IF NOT EXISTS idx_email_verification_email ON email_verification_otps(email);

            -- Ensure Manage Accounts system tables exist
            CREATE TABLE IF NOT EXISTS account_change_operations (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                user_id UUID NOT NULL,
                change_type VARCHAR(30) NOT NULL,
                current_value VARCHAR(255) NOT NULL,
                requested_value VARCHAR(255) NOT NULL,
                stage VARCHAR(50) NOT NULL,
                old_challenge_id UUID NULL,
                new_challenge_id UUID NULL,
                attempts INT DEFAULT 0,
                expires_at TIMESTAMPTZ NOT NULL,
                completed_at TIMESTAMPTZ NULL,
                cancelled_at TIMESTAMPTZ NULL,
                cancellation_reason TEXT NULL,
                metadata JSONB DEFAULT '{}'::jsonb,
                created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
            CREATE INDEX IF NOT EXISTS idx_account_change_ops_user_stage ON account_change_operations(user_id, stage);

            CREATE TABLE IF NOT EXISTS account_change_challenges (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                operation_id UUID NOT NULL REFERENCES account_change_operations(id) ON DELETE CASCADE,
                user_id UUID NOT NULL,
                challenge_type VARCHAR(50) NOT NULL,
                destination VARCHAR(255) NOT NULL,
                otp_hash VARCHAR(64) NOT NULL,
                status VARCHAR(20) DEFAULT 'pending',
                attempts INT DEFAULT 0,
                ip_address VARCHAR(45) NULL,
                user_agent TEXT NULL,
                resend_count INT DEFAULT 0,
                last_resent_at TIMESTAMPTZ NULL,
                expires_at TIMESTAMPTZ NOT NULL,
                consumed_at TIMESTAMPTZ NULL,
                created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
            CREATE INDEX IF NOT EXISTS idx_account_change_challenges_op ON account_change_challenges(operation_id, status);

            CREATE TABLE IF NOT EXISTS account_change_history (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                user_id UUID NOT NULL,
                operation_id UUID NULL UNIQUE,
                change_type VARCHAR(30) NOT NULL,
                old_value VARCHAR(255) NOT NULL,
                new_value VARCHAR(255) NOT NULL,
                ip_address VARCHAR(45) NULL,
                user_agent TEXT NULL,
                created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
            CREATE INDEX IF NOT EXISTS idx_account_change_history_monthly ON account_change_history(user_id, change_type, created_at DESC);

            CREATE TABLE IF NOT EXISTS account_data_exports (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                user_id UUID NOT NULL,
                export_id VARCHAR(64) UNIQUE NOT NULL,
                requested_categories TEXT[] NOT NULL DEFAULT '{}',
                sha256_checksum VARCHAR(64) NOT NULL,
                file_size_bytes INTEGER NOT NULL,
                record_counts JSONB NOT NULL DEFAULT '{}'::jsonb,
                ip_address VARCHAR(45) NULL,
                user_agent TEXT NULL,
                created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
                expires_at TIMESTAMPTZ NOT NULL DEFAULT (CURRENT_TIMESTAMP + INTERVAL '48 hours')
            );
            CREATE INDEX IF NOT EXISTS idx_account_data_exports_user ON account_data_exports(user_id, created_at DESC);
            CREATE INDEX IF NOT EXISTS idx_account_data_exports_export_id ON account_data_exports(export_id);

            -- Ensure resume upload intent tracking & cleanup queues exist
            CREATE TABLE IF NOT EXISTS resume_upload_intents (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                user_id UUID,
                username VARCHAR(100),
                user_email VARCHAR(255),
                public_id TEXT NOT NULL UNIQUE,
                signature TEXT NOT NULL,
                timestamp BIGINT NOT NULL,
                folder TEXT NOT NULL,
                status VARCHAR(20) NOT NULL DEFAULT 'pending',
                expires_at TIMESTAMPTZ NOT NULL,
                created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
            CREATE INDEX IF NOT EXISTS idx_resume_upload_intents_public_id ON resume_upload_intents(public_id);
            CREATE INDEX IF NOT EXISTS idx_resume_upload_intents_user ON resume_upload_intents(username, status);

            CREATE TABLE IF NOT EXISTS resume_cleanup_queue (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                public_id TEXT NOT NULL,
                resource_type VARCHAR(20) NOT NULL DEFAULT 'raw',
                reason VARCHAR(50) NOT NULL,
                attempts INT NOT NULL DEFAULT 0,
                status VARCHAR(20) NOT NULL DEFAULT 'pending',
                last_error TEXT NULL,
                created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
            CREATE INDEX IF NOT EXISTS idx_resume_cleanup_queue_status ON resume_cleanup_queue(status);

            -- =========================================================================
            -- Resume Intelligence: Document Uploads, Real Analyses & Consent-Based Sync
            -- =========================================================================
            CREATE TABLE IF NOT EXISTS resume_uploads (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                user_id UUID,
                username VARCHAR(100) NOT NULL,
                storage_reference TEXT NOT NULL,
                storage_provider VARCHAR(50) NOT NULL DEFAULT 'cloudinary',
                original_filename VARCHAR(255) NOT NULL,
                validated_mime_type VARCHAR(100) NOT NULL,
                file_size INT NOT NULL,
                checksum VARCHAR(64) NOT NULL,
                processing_status VARCHAR(50) NOT NULL DEFAULT 'uploaded',
                ai_consent_granted BOOLEAN DEFAULT false,
                ai_consent_timestamp TIMESTAMPTZ NULL,
                error_message TEXT NULL,
                retention_status VARCHAR(50) DEFAULT 'active',
                sync_review_status VARCHAR(50) DEFAULT 'pending',
                uploaded_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
                analysis_completed_at TIMESTAMPTZ NULL
            );
            ALTER TABLE resume_uploads ADD COLUMN IF NOT EXISTS storage_provider VARCHAR(50) DEFAULT 'cloudinary';
            ALTER TABLE resume_uploads ADD COLUMN IF NOT EXISTS ai_consent_granted BOOLEAN DEFAULT false;
            ALTER TABLE resume_uploads ADD COLUMN IF NOT EXISTS ai_consent_timestamp TIMESTAMPTZ NULL;
            ALTER TABLE resume_uploads ADD COLUMN IF NOT EXISTS error_message TEXT NULL;
            ALTER TABLE resume_uploads ADD COLUMN IF NOT EXISTS retention_status VARCHAR(50) DEFAULT 'active';
            ALTER TABLE resume_uploads ADD COLUMN IF NOT EXISTS sync_review_status VARCHAR(50) DEFAULT 'pending';
            ALTER TABLE resume_uploads ADD COLUMN IF NOT EXISTS analysis_completed_at TIMESTAMPTZ NULL;
            CREATE INDEX IF NOT EXISTS idx_resume_uploads_username ON resume_uploads(username, uploaded_at DESC);
            CREATE INDEX IF NOT EXISTS idx_resume_uploads_checksum ON resume_uploads(checksum);
            CREATE INDEX IF NOT EXISTS idx_resume_uploads_sync ON resume_uploads(username, sync_review_status);

            CREATE TABLE IF NOT EXISTS resume_analyses (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                resume_upload_id UUID,
                user_id UUID,
                username VARCHAR(100) NOT NULL,
                analyzer_version VARCHAR(50) NOT NULL DEFAULT 'v1.0-orbix-intelligence',
                model_identifier VARCHAR(100) NULL,
                extracted_fields JSONB NOT NULL DEFAULT '{}'::jsonb,
                findings JSONB NOT NULL DEFAULT '[]'::jsonb,
                score_breakdown JSONB NOT NULL DEFAULT '{}'::jsonb,
                extraction_confidence_score NUMERIC(5,2) NOT NULL DEFAULT 0.00,
                profile_comparison JSONB NOT NULL DEFAULT '{}'::jsonb,
                analysis_status VARCHAR(50) NOT NULL DEFAULT 'completed',
                created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
            ALTER TABLE resume_analyses ADD COLUMN IF NOT EXISTS resume_upload_id UUID;
            ALTER TABLE resume_analyses ADD COLUMN IF NOT EXISTS resume_id UUID;
            ALTER TABLE resume_analyses ADD COLUMN IF NOT EXISTS version_id UUID;
            ALTER TABLE resume_analyses ADD COLUMN IF NOT EXISTS model_identifier VARCHAR(100) NULL;
            ALTER TABLE resume_analyses ADD COLUMN IF NOT EXISTS extracted_fields JSONB DEFAULT '{}'::jsonb;
            ALTER TABLE resume_analyses ADD COLUMN IF NOT EXISTS findings JSONB DEFAULT '[]'::jsonb;
            ALTER TABLE resume_analyses ADD COLUMN IF NOT EXISTS score_breakdown JSONB DEFAULT '{}'::jsonb;
            ALTER TABLE resume_analyses ADD COLUMN IF NOT EXISTS extraction_confidence_score NUMERIC(5,2) DEFAULT 0.00;
            ALTER TABLE resume_analyses ADD COLUMN IF NOT EXISTS profile_comparison JSONB DEFAULT '{}'::jsonb;
            ALTER TABLE resume_analyses ADD COLUMN IF NOT EXISTS analysis_status VARCHAR(50) DEFAULT 'completed';
            CREATE INDEX IF NOT EXISTS idx_resume_analyses_upload ON resume_analyses(resume_upload_id);
            CREATE INDEX IF NOT EXISTS idx_resume_analyses_user ON resume_analyses(username, created_at DESC);

            CREATE TABLE IF NOT EXISTS resume_profile_sync_reviews (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                resume_upload_id UUID,
                user_id UUID,
                username VARCHAR(100) NOT NULL,
                review_status VARCHAR(50) NOT NULL DEFAULT 'pending',
                proposed_changes JSONB NOT NULL DEFAULT '[]'::jsonb,
                selected_changes JSONB DEFAULT '[]'::jsonb,
                result_summary JSONB DEFAULT '{}'::jsonb,
                reviewed_at TIMESTAMPTZ NULL,
                synchronized_at TIMESTAMPTZ NULL,
                created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
            ALTER TABLE resume_profile_sync_reviews ADD COLUMN IF NOT EXISTS resume_upload_id UUID;
            ALTER TABLE resume_profile_sync_reviews ADD COLUMN IF NOT EXISTS proposed_changes JSONB DEFAULT '[]'::jsonb;
            ALTER TABLE resume_profile_sync_reviews ADD COLUMN IF NOT EXISTS selected_changes JSONB DEFAULT '[]'::jsonb;
            ALTER TABLE resume_profile_sync_reviews ADD COLUMN IF NOT EXISTS result_summary JSONB DEFAULT '{}'::jsonb;
            ALTER TABLE resume_profile_sync_reviews ADD COLUMN IF NOT EXISTS review_status VARCHAR(50) DEFAULT 'pending';
            CREATE INDEX IF NOT EXISTS idx_resume_sync_reviews_upload ON resume_profile_sync_reviews(resume_upload_id);
            CREATE INDEX IF NOT EXISTS idx_resume_sync_reviews_user ON resume_profile_sync_reviews(username, review_status);

            -- Ensure recruiter messages and notifications tables exist
            CREATE TABLE IF NOT EXISTS recruiter_messages (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                recipient_user_id UUID,
                recipient_username VARCHAR(100) NOT NULL,
                recipient_email VARCHAR(255),
                sender_name VARCHAR(150) NOT NULL,
                sender_email VARCHAR(255) NOT NULL,
                communication_email VARCHAR(255),
                company VARCHAR(200) NULL,
                message TEXT NOT NULL,
                status VARCHAR(50) DEFAULT 'delivered',
                is_read BOOLEAN DEFAULT false,
                created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
            ALTER TABLE recruiter_messages ADD COLUMN IF NOT EXISTS communication_email VARCHAR(255);
            ALTER TABLE recruiter_messages ADD COLUMN IF NOT EXISTS status VARCHAR(50) DEFAULT 'delivered';
            ALTER TABLE recruiter_messages ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP;
            CREATE INDEX IF NOT EXISTS idx_recruiter_messages_recipient ON recruiter_messages(recipient_username);
            CREATE INDEX IF NOT EXISTS idx_recruiter_messages_created_at ON recruiter_messages(created_at DESC);

            CREATE TABLE IF NOT EXISTS user_notifications (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                user_id UUID,
                username VARCHAR(100) NOT NULL,
                title VARCHAR(200) NOT NULL,
                body TEXT NOT NULL,
                type VARCHAR(50) DEFAULT 'hire_inquiry',
                metadata JSONB DEFAULT '{}'::jsonb,
                is_read BOOLEAN DEFAULT false,
                read_at TIMESTAMPTZ NULL,
                created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
            ALTER TABLE user_notifications ADD COLUMN IF NOT EXISTS read_at TIMESTAMPTZ NULL;
            CREATE INDEX IF NOT EXISTS idx_user_notifications_username ON user_notifications(username, is_read);
            CREATE INDEX IF NOT EXISTS idx_user_notifications_unread ON user_notifications(username, is_read, created_at DESC);

            -- Resume Intelligence: Dedicated structured resumes, versions & real analyses
            CREATE TABLE IF NOT EXISTS user_resumes (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                user_id UUID,
                username VARCHAR(100) NOT NULL,
                title VARCHAR(255) NOT NULL DEFAULT 'My Developer Resume',
                target_role VARCHAR(255) DEFAULT 'Full Stack Engineer',
                template_id VARCHAR(50) DEFAULT 'ats_clean_single',
                content JSONB NOT NULL DEFAULT '{}'::jsonb,
                completeness_score INT DEFAULT 0,
                is_primary BOOLEAN DEFAULT true,
                created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
            CREATE INDEX IF NOT EXISTS idx_user_resumes_user ON user_resumes(username, is_primary);
            CREATE INDEX IF NOT EXISTS idx_user_resumes_updated ON user_resumes(updated_at DESC);

            CREATE TABLE IF NOT EXISTS resume_versions (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                resume_id UUID NOT NULL REFERENCES user_resumes(id) ON DELETE CASCADE,
                user_id UUID,
                username VARCHAR(100) NOT NULL,
                version_number INT NOT NULL DEFAULT 1,
                version_label VARCHAR(100) NOT NULL DEFAULT 'Initial Draft',
                target_role VARCHAR(255),
                company_name VARCHAR(255),
                job_description TEXT,
                content JSONB NOT NULL DEFAULT '{}'::jsonb,
                created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
            ALTER TABLE resume_versions ADD COLUMN IF NOT EXISTS resume_id UUID;
            CREATE INDEX IF NOT EXISTS idx_resume_versions_resume ON resume_versions(resume_id, version_number DESC);

            CREATE TABLE IF NOT EXISTS resume_analyses (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                resume_id UUID,
                version_id UUID,
                user_id UUID,
                username VARCHAR(100) NOT NULL,
                analyzer_version VARCHAR(50) NOT NULL DEFAULT 'v2.0-ats-strict',
                overall_score INT NOT NULL DEFAULT 0,
                score_breakdown JSONB NOT NULL DEFAULT '{}'::jsonb,
                findings JSONB NOT NULL DEFAULT '[]'::jsonb,
                checks_summary JSONB NOT NULL DEFAULT '{}'::jsonb,
                job_match_report JSONB DEFAULT NULL,
                source_type VARCHAR(50) DEFAULT 'structured',
                source_filename VARCHAR(255),
                source_filesize INT,
                created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
            ALTER TABLE resume_analyses ADD COLUMN IF NOT EXISTS resume_id UUID;
            ALTER TABLE resume_analyses ADD COLUMN IF NOT EXISTS version_id UUID;
            ALTER TABLE resume_analyses ADD COLUMN IF NOT EXISTS overall_score INT DEFAULT 0;
            ALTER TABLE resume_analyses ADD COLUMN IF NOT EXISTS checks_summary JSONB DEFAULT '{}'::jsonb;
            ALTER TABLE resume_analyses ADD COLUMN IF NOT EXISTS job_match_report JSONB DEFAULT NULL;
            ALTER TABLE resume_analyses ADD COLUMN IF NOT EXISTS source_type VARCHAR(50) DEFAULT 'structured';
            ALTER TABLE resume_analyses ADD COLUMN IF NOT EXISTS source_filename VARCHAR(255);
            ALTER TABLE resume_analyses ADD COLUMN IF NOT EXISTS source_filesize INT;
            CREATE INDEX IF NOT EXISTS idx_resume_analyses_user ON resume_analyses(username, created_at DESC);
            CREATE INDEX IF NOT EXISTS idx_resume_analyses_resume ON resume_analyses(resume_id, created_at DESC);

            -- Ensure leaderboard_entries precomputed projection table exists
            CREATE TABLE IF NOT EXISTS leaderboard_entries (
                user_id UUID PRIMARY KEY,
                username VARCHAR(100) NOT NULL UNIQUE,
                display_name VARCHAR(150) NOT NULL,
                avatar_url TEXT NULL,
                college VARCHAR(255) NULL,
                is_verified BOOLEAN DEFAULT false,
                score INT NOT NULL DEFAULT 0,
                score_breakdown JSONB NOT NULL DEFAULT '{}'::jsonb,
                total_solved INT NOT NULL DEFAULT 0,
                total_contests INT NOT NULL DEFAULT 0,
                platform_ratings JSONB NOT NULL DEFAULT '{}'::jsonb,
                streak INT NOT NULL DEFAULT 0,
                global_rank INT DEFAULT NULL,
                is_public BOOLEAN DEFAULT true,
                updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
            CREATE INDEX IF NOT EXISTS idx_leaderboard_score_rank ON leaderboard_entries(score DESC, total_solved DESC, username ASC);
            CREATE INDEX IF NOT EXISTS idx_leaderboard_username ON leaderboard_entries(username);
            CREATE INDEX IF NOT EXISTS idx_leaderboard_global_rank ON leaderboard_entries(global_rank);
            CREATE INDEX IF NOT EXISTS idx_leaderboard_is_public ON leaderboard_entries(is_public);

            -- Ensure all projection columns exist on leaderboard_entries (for existing or newly provisioned databases)
            ALTER TABLE leaderboard_entries ADD COLUMN IF NOT EXISTS display_name VARCHAR(150);
            ALTER TABLE leaderboard_entries ADD COLUMN IF NOT EXISTS avatar_url TEXT;
            ALTER TABLE leaderboard_entries ADD COLUMN IF NOT EXISTS college VARCHAR(255);
            ALTER TABLE leaderboard_entries ADD COLUMN IF NOT EXISTS college_id UUID;
            ALTER TABLE leaderboard_entries ADD COLUMN IF NOT EXISTS is_verified BOOLEAN DEFAULT false;
            ALTER TABLE leaderboard_entries ADD COLUMN IF NOT EXISTS score INT NOT NULL DEFAULT 0;
            ALTER TABLE leaderboard_entries ADD COLUMN IF NOT EXISTS score_breakdown JSONB NOT NULL DEFAULT '{}'::jsonb;
            ALTER TABLE leaderboard_entries ADD COLUMN IF NOT EXISTS total_solved INT NOT NULL DEFAULT 0;
            ALTER TABLE leaderboard_entries ADD COLUMN IF NOT EXISTS total_contests INT NOT NULL DEFAULT 0;
            ALTER TABLE leaderboard_entries ADD COLUMN IF NOT EXISTS platform_ratings JSONB NOT NULL DEFAULT '{}'::jsonb;
            ALTER TABLE leaderboard_entries ADD COLUMN IF NOT EXISTS streak INT NOT NULL DEFAULT 0;
            ALTER TABLE leaderboard_entries ADD COLUMN IF NOT EXISTS global_rank INT DEFAULT NULL;
            ALTER TABLE leaderboard_entries ADD COLUMN IF NOT EXISTS is_public BOOLEAN DEFAULT true;
            ALTER TABLE leaderboard_entries ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP;

            -- Ensure photo_upload_intents table exists for signed upload tracking and replay protection
            CREATE TABLE IF NOT EXISTS photo_upload_intents (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                user_id UUID,
                username VARCHAR(100),
                user_email VARCHAR(255),
                public_id TEXT NOT NULL UNIQUE,
                signature TEXT NOT NULL,
                timestamp BIGINT NOT NULL,
                folder TEXT NOT NULL,
                status VARCHAR(20) NOT NULL DEFAULT 'pending',
                expires_at TIMESTAMPTZ NOT NULL,
                created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
            CREATE INDEX IF NOT EXISTS idx_photo_upload_intents_public_id ON photo_upload_intents(public_id);
            CREATE INDEX IF NOT EXISTS idx_photo_upload_intents_user ON photo_upload_intents(username, status);

            -- Ensure photo_cleanup_queue table exists for safe, retryable asset deletion
            CREATE TABLE IF NOT EXISTS photo_cleanup_queue (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                public_id TEXT NOT NULL,
                reason VARCHAR(50) NOT NULL,
                attempts INT NOT NULL DEFAULT 0,
                status VARCHAR(20) NOT NULL DEFAULT 'pending',
                last_error TEXT NULL,
                created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
            CREATE INDEX IF NOT EXISTS idx_photo_cleanup_queue_status ON photo_cleanup_queue(status);

            -- Verified Indian Institution Directory
            CREATE TABLE IF NOT EXISTS institutions (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                official_name VARCHAR(500) NOT NULL,
                normalized_name VARCHAR(500) NOT NULL,
                aliases TEXT[] DEFAULT '{}',
                aishe_code VARCHAR(50) UNIQUE,
                state VARCHAR(100),
                district VARCHAR(150),
                city VARCHAR(150),
                institution_type VARCHAR(100),
                website VARCHAR(500),
                verification_status VARCHAR(30) NOT NULL DEFAULT 'unverified',
                verification_basis TEXT,
                is_active BOOLEAN NOT NULL DEFAULT true,
                last_verified_at TIMESTAMPTZ,
                source_year VARCHAR(20),
                created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
            CREATE INDEX IF NOT EXISTS idx_institutions_normalized_name ON institutions (normalized_name varchar_pattern_ops);
            CREATE INDEX IF NOT EXISTS idx_institutions_status_active ON institutions (verification_status, is_active) WHERE verification_status = 'verified' AND is_active = true;
            CREATE INDEX IF NOT EXISTS idx_institutions_state ON institutions (state);
            CREATE INDEX IF NOT EXISTS idx_institutions_aishe_code ON institutions (aishe_code) WHERE aishe_code IS NOT NULL;

            CREATE TABLE IF NOT EXISTS institution_regulatory_ids (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                institution_id UUID NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
                regulator VARCHAR(50) NOT NULL,
                identifier VARCHAR(100) NOT NULL,
                status VARCHAR(50),
                valid_from DATE,
                valid_until DATE,
                created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
                CONSTRAINT unique_institution_regulator UNIQUE (institution_id, regulator, identifier)
            );
            CREATE INDEX IF NOT EXISTS idx_institution_regulatory_ids_institution ON institution_regulatory_ids (institution_id);

            CREATE TABLE IF NOT EXISTS institution_sources (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                institution_id UUID NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
                source_name VARCHAR(200) NOT NULL,
                source_url TEXT,
                source_record_id VARCHAR(100),
                source_publication_year VARCHAR(20),
                retrieval_date DATE NOT NULL DEFAULT CURRENT_DATE,
                verification_result VARCHAR(50) NOT NULL DEFAULT 'confirmed',
                notes TEXT,
                created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
            CREATE INDEX IF NOT EXISTS idx_institution_sources_institution ON institution_sources (institution_id);

            CREATE TABLE IF NOT EXISTS institution_verification_requests (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                submitted_by_user_id UUID,
                submitted_by_username VARCHAR(100),
                institution_name VARCHAR(500) NOT NULL,
                institution_website VARCHAR(500),
                supporting_reference TEXT,
                status VARCHAR(30) NOT NULL DEFAULT 'pending',
                admin_notes TEXT,
                resolved_institution_id UUID REFERENCES institutions(id),
                created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
            CREATE INDEX IF NOT EXISTS idx_verification_requests_status ON institution_verification_requests (status);
            CREATE INDEX IF NOT EXISTS idx_verification_requests_user ON institution_verification_requests (submitted_by_user_id);

            ALTER TABLE users ADD COLUMN IF NOT EXISTS college_id UUID;
            ALTER TABLE users ADD COLUMN IF NOT EXISTS college_updated_at TIMESTAMPTZ DEFAULT NULL;
            CREATE INDEX IF NOT EXISTS idx_users_college_id ON users (college_id);
            ALTER TABLE leaderboard_entries ADD COLUMN IF NOT EXISTS college_id UUID;
            CREATE INDEX IF NOT EXISTS idx_leaderboard_college_id ON leaderboard_entries (college_id);
            CREATE INDEX IF NOT EXISTS idx_leaderboard_college_score ON leaderboard_entries (college_id, score DESC, total_solved DESC, username ASC) WHERE is_public = true AND college_id IS NOT NULL;

            -- Relationship action logs for quota enforcement (20/day, 50/week)
            CREATE TABLE IF NOT EXISTS user_relationship_action_logs (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                actor_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                target_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                action_type VARCHAR(30) NOT NULL CHECK (action_type IN ('request', 'block')),
                created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
            CREATE INDEX IF NOT EXISTS idx_rel_action_logs_actor_type_time 
                ON user_relationship_action_logs(actor_id, action_type, created_at DESC);
            CREATE INDEX IF NOT EXISTS idx_rel_action_logs_actor_target 
                ON user_relationship_action_logs(actor_id, target_id, action_type, created_at DESC);
            CREATE INDEX IF NOT EXISTS idx_rel_action_logs_created_at 
                ON user_relationship_action_logs(created_at);

            -- Optimized partial indexes for pending relationship queries
            CREATE INDEX IF NOT EXISTS idx_relationships_requested_by_pending 
                ON user_relationships(requested_by, created_at DESC) 
                WHERE status = 'pending';
            CREATE INDEX IF NOT EXISTS idx_relationships_low_pending 
                ON user_relationships(user_low_id, requested_by, created_at DESC) 
                WHERE status = 'pending';
            CREATE INDEX IF NOT EXISTS idx_relationships_high_pending 
                ON user_relationships(user_high_id, requested_by, created_at DESC) 
                WHERE status = 'pending';

            -- Ensure club_events location_type constraint permits 'in_person', 'online', 'virtual', 'hybrid'
            -- and status constraint permits 'draft', 'published', 'completed', 'cancelled'
            DO $$
            BEGIN
                IF EXISTS (
                    SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'club_events'
                ) THEN
                    ALTER TABLE public.club_events DROP CONSTRAINT IF EXISTS club_events_location_type_check;
                    ALTER TABLE public.club_events ADD CONSTRAINT club_events_location_type_check
                        CHECK (location_type IN ('in_person', 'online', 'virtual', 'hybrid'));

                    ALTER TABLE public.club_events DROP CONSTRAINT IF EXISTS club_events_status_check;
                    ALTER TABLE public.club_events ADD CONSTRAINT club_events_status_check
                        CHECK (status IN ('draft', 'published', 'completed', 'cancelled'));

                    ALTER TABLE public.verified_clubs 
                        ADD COLUMN IF NOT EXISTS category_updated_at TIMESTAMPTZ;
                END IF;

                -- Ensure club_event_registrations status constraint supports full approval flow
                IF EXISTS (
                    SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'club_event_registrations'
                ) THEN
                    ALTER TABLE public.club_event_registrations DROP CONSTRAINT IF EXISTS club_event_registrations_status_check;
                    ALTER TABLE public.club_event_registrations ADD CONSTRAINT club_event_registrations_status_check
                        CHECK (status IN ('pending', 'registered', 'attended', 'waitlisted', 'rejected', 'cancelled', 'blocked'));
                    ALTER TABLE public.club_event_registrations ALTER COLUMN status SET DEFAULT 'pending';
                    ALTER TABLE public.club_event_registrations ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;
                    ALTER TABLE public.club_event_registrations ADD COLUMN IF NOT EXISTS reviewed_by_user_id UUID REFERENCES public.users(id) ON DELETE SET NULL;
                    ALTER TABLE public.club_event_registrations ADD COLUMN IF NOT EXISTS review_notes TEXT;
                    CREATE INDEX IF NOT EXISTS idx_club_event_registrations_status ON public.club_event_registrations(event_id, status);
                END IF;

                -- Ensure club_certificates table exists
                CREATE TABLE IF NOT EXISTS public.club_certificates (
                    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                    club_id UUID NOT NULL REFERENCES public.verified_clubs(id) ON DELETE CASCADE,
                    user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
                    event_id UUID REFERENCES public.club_events(id) ON DELETE SET NULL,
                    title VARCHAR(255) NOT NULL,
                    certificate_type VARCHAR(50) NOT NULL DEFAULT 'participation' CHECK (
                        certificate_type IN ('participation', 'excellence', 'merit', 'contributor', 'organizer', 'appreciation')
                    ),
                    recipient_name VARCHAR(255) NOT NULL,
                    recipient_email VARCHAR(255),
                    description TEXT,
                    credential_code VARCHAR(64) NOT NULL UNIQUE,
                    signer_name VARCHAR(150),
                    signer_role VARCHAR(150),
                    issued_by_user_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
                    issue_date TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    metadata JSONB DEFAULT '{}'::jsonb,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
                );

                CREATE INDEX IF NOT EXISTS idx_club_certificates_user ON public.club_certificates(user_id, created_at DESC);
                CREATE INDEX IF NOT EXISTS idx_club_certificates_club ON public.club_certificates(club_id, created_at DESC);
                CREATE INDEX IF NOT EXISTS idx_club_certificates_event ON public.club_certificates(event_id);
                CREATE INDEX IF NOT EXISTS idx_club_certificates_code ON public.club_certificates(credential_code);

                -- Certificate Studio Ecosystem (Migration 037)
                CREATE TABLE IF NOT EXISTS public.certificate_templates (
                    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                    club_id UUID REFERENCES public.verified_clubs(id) ON DELETE CASCADE,
                    is_system BOOLEAN NOT NULL DEFAULT false,
                    name VARCHAR(255) NOT NULL,
                    category VARCHAR(100) NOT NULL DEFAULT 'event',
                    design JSONB NOT NULL DEFAULT '{}'::jsonb,
                    background_asset_url TEXT,
                    background_fit VARCHAR(20) DEFAULT 'cover',
                    orientation VARCHAR(20) NOT NULL DEFAULT 'landscape',
                    page_width INT NOT NULL DEFAULT 842,
                    page_height INT NOT NULL DEFAULT 595,
                    version INT NOT NULL DEFAULT 1,
                    status VARCHAR(30) NOT NULL DEFAULT 'published',
                    thumbnail_url TEXT,
                    created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                );
                CREATE INDEX IF NOT EXISTS idx_cert_templates_club ON public.certificate_templates(club_id, status);
                CREATE INDEX IF NOT EXISTS idx_cert_templates_system ON public.certificate_templates(is_system, category);

                CREATE TABLE IF NOT EXISTS public.certificate_batches (
                    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                    club_id UUID NOT NULL REFERENCES public.verified_clubs(id) ON DELETE CASCADE,
                    event_id UUID REFERENCES public.club_events(id) ON DELETE SET NULL,
                    template_id UUID REFERENCES public.certificate_templates(id) ON DELETE SET NULL,
                    template_version INT NOT NULL DEFAULT 1,
                    title VARCHAR(255) NOT NULL,
                    certificate_type VARCHAR(50) NOT NULL DEFAULT 'participation',
                    issuance_source VARCHAR(50) NOT NULL DEFAULT 'event',
                    total_recipients INT NOT NULL DEFAULT 0,
                    successful_count INT NOT NULL DEFAULT 0,
                    failed_count INT NOT NULL DEFAULT 0,
                    status VARCHAR(30) NOT NULL DEFAULT 'completed',
                    error_log JSONB DEFAULT '[]'::jsonb,
                    batch_payload JSONB DEFAULT '{}'::jsonb,
                    idempotency_key VARCHAR(128),
                    issued_by_user_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                );
                CREATE INDEX IF NOT EXISTS idx_cert_batches_club ON public.certificate_batches(club_id, created_at DESC);
                CREATE INDEX IF NOT EXISTS idx_cert_batches_event ON public.certificate_batches(event_id);
                CREATE INDEX IF NOT EXISTS idx_cert_batches_idempotency ON public.certificate_batches(idempotency_key) WHERE idempotency_key IS NOT NULL;

                ALTER TABLE public.club_certificates
                    ADD COLUMN IF NOT EXISTS template_id UUID REFERENCES public.certificate_templates(id) ON DELETE SET NULL,
                    ADD COLUMN IF NOT EXISTS template_version INT DEFAULT 1,
                    ADD COLUMN IF NOT EXISTS batch_id UUID REFERENCES public.certificate_batches(id) ON DELETE SET NULL,
                    ADD COLUMN IF NOT EXISTS team_id UUID REFERENCES public.club_teams(id) ON DELETE SET NULL,
                    ADD COLUMN IF NOT EXISTS design_snapshot JSONB DEFAULT '{}'::jsonb,
                    ADD COLUMN IF NOT EXISTS recipient_snapshot JSONB DEFAULT '{}'::jsonb,
                    ADD COLUMN IF NOT EXISTS pdf_url TEXT,
                    ADD COLUMN IF NOT EXISTS preview_url TEXT,
                    ADD COLUMN IF NOT EXISTS sha256_hash VARCHAR(64),
                    ADD COLUMN IF NOT EXISTS is_revoked BOOLEAN NOT NULL DEFAULT false,
                    ADD COLUMN IF NOT EXISTS revoked_at TIMESTAMPTZ,
                    ADD COLUMN IF NOT EXISTS revocation_reason TEXT,
                    ADD COLUMN IF NOT EXISTS revoked_by_user_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
                    ADD COLUMN IF NOT EXISTS verification_count INT NOT NULL DEFAULT 0,
                    ADD COLUMN IF NOT EXISTS last_verified_at TIMESTAMPTZ;

                -- Performance and Scalability composite indexes (Phase 19)
                CREATE INDEX IF NOT EXISTS idx_club_certificates_batch ON public.club_certificates(batch_id);
                CREATE INDEX IF NOT EXISTS idx_club_certificates_team ON public.club_certificates(team_id);
                CREATE INDEX IF NOT EXISTS idx_club_certificates_code_lower ON public.club_certificates(LOWER(credential_code));
                CREATE INDEX IF NOT EXISTS idx_club_certificates_user_issue ON public.club_certificates(user_id, issue_date DESC);
                CREATE INDEX IF NOT EXISTS idx_club_certificates_club_issue ON public.club_certificates(club_id, issue_date DESC);

                -- Legal Consent & Minor Protection (Migration 030)
                ALTER TABLE public.users ADD COLUMN IF NOT EXISTS terms_version VARCHAR(32) DEFAULT 'v1.0';
                ALTER TABLE public.users ADD COLUMN IF NOT EXISTS terms_accepted_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP;
                ALTER TABLE public.users ADD COLUMN IF NOT EXISTS privacy_policy_accepted BOOLEAN DEFAULT TRUE;
                ALTER TABLE public.users ADD COLUMN IF NOT EXISTS privacy_policy_version VARCHAR(32) DEFAULT 'v1.0';
                ALTER TABLE public.users ADD COLUMN IF NOT EXISTS privacy_policy_accepted_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP;
                ALTER TABLE public.users ADD COLUMN IF NOT EXISTS is_age_18_confirmed BOOLEAN DEFAULT TRUE;
                ALTER TABLE public.users ADD COLUMN IF NOT EXISTS age_confirmed_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP;

                CREATE TABLE IF NOT EXISTS public.user_legal_consents (
                    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                    user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
                    document_type VARCHAR(50) NOT NULL,
                    document_version VARCHAR(32) NOT NULL DEFAULT 'v1.0',
                    action VARCHAR(50) NOT NULL DEFAULT 'accepted',
                    ip_address VARCHAR(100),
                    user_agent TEXT,
                    metadata JSONB DEFAULT '{}'::jsonb,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
                );
                CREATE INDEX IF NOT EXISTS idx_user_legal_consents_user ON public.user_legal_consents(user_id);
                CREATE INDEX IF NOT EXISTS idx_user_legal_consents_type ON public.user_legal_consents(user_id, document_type);
                CREATE INDEX IF NOT EXISTS idx_user_legal_consents_created ON public.user_legal_consents(created_at DESC);

                IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'club_event_registrations') THEN
                    ALTER TABLE public.club_event_registrations ADD COLUMN IF NOT EXISTS is_attendee_under_18 BOOLEAN DEFAULT FALSE;
                    ALTER TABLE public.club_event_registrations ADD COLUMN IF NOT EXISTS guardian_name VARCHAR(255);
                    ALTER TABLE public.club_event_registrations ADD COLUMN IF NOT EXISTS guardian_email VARCHAR(255);
                    ALTER TABLE public.club_event_registrations ADD COLUMN IF NOT EXISTS guardian_phone VARCHAR(50);
                    ALTER TABLE public.club_event_registrations ADD COLUMN IF NOT EXISTS guardian_relationship VARCHAR(100);
                    ALTER TABLE public.club_event_registrations ADD COLUMN IF NOT EXISTS guardian_consent_status VARCHAR(50) DEFAULT 'not_required';
                    ALTER TABLE public.club_event_registrations ADD COLUMN IF NOT EXISTS guardian_consent_token VARCHAR(128);
                    ALTER TABLE public.club_event_registrations ADD COLUMN IF NOT EXISTS guardian_consent_token_expires_at TIMESTAMPTZ;
                    ALTER TABLE public.club_event_registrations ADD COLUMN IF NOT EXISTS guardian_consent_verified_at TIMESTAMPTZ;
                    ALTER TABLE public.club_event_registrations ADD COLUMN IF NOT EXISTS guardian_consent_ip VARCHAR(100);
                    ALTER TABLE public.club_event_registrations ADD COLUMN IF NOT EXISTS guardian_consent_user_agent TEXT;
                    ALTER TABLE public.club_event_registrations DROP CONSTRAINT IF EXISTS club_event_registrations_guardian_status_check;
                    ALTER TABLE public.club_event_registrations ADD CONSTRAINT club_event_registrations_guardian_status_check
                        CHECK (guardian_consent_status IN ('not_required', 'pending_verification', 'verified', 'rejected', 'withdrawn'));
                    CREATE INDEX IF NOT EXISTS idx_club_event_reg_guardian_token ON public.club_event_registrations(guardian_consent_token) WHERE guardian_consent_token IS NOT NULL;
                    CREATE INDEX IF NOT EXISTS idx_club_event_reg_minor_consent ON public.club_event_registrations(event_id, guardian_consent_status);
                END IF;

                IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'account_deletion_requests') THEN
                    ALTER TABLE public.account_deletion_requests DROP CONSTRAINT IF EXISTS account_deletion_requests_user_id_fkey;
                    ALTER TABLE public.account_deletion_requests ALTER COLUMN user_id DROP NOT NULL;
                    ALTER TABLE public.account_deletion_requests ADD CONSTRAINT account_deletion_requests_user_id_fkey
                        FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE SET NULL;
                    ALTER TABLE public.account_deletion_requests ADD COLUMN IF NOT EXISTS user_email_hash VARCHAR(64);
                    ALTER TABLE public.account_deletion_requests ADD COLUMN IF NOT EXISTS purge_log JSONB DEFAULT '{}'::jsonb;
                END IF;

                -- Ensure Dynamic Event Registration Form Builder schema exists
                CREATE TABLE IF NOT EXISTS public.club_event_forms (
                    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                    event_id UUID NOT NULL REFERENCES public.club_events(id) ON DELETE CASCADE,
                    club_id UUID NOT NULL REFERENCES public.verified_clubs(id) ON DELETE CASCADE,
                    title TEXT NOT NULL,
                    description TEXT,
                    header_image_url TEXT,
                    header_image_public_id TEXT,
                    theme_settings JSONB NOT NULL DEFAULT '{
                        "accentColor": "#38BDF8",
                        "fontFamily": "sans",
                        "headerPosition": "center"
                    }'::jsonb,
                    settings JSONB NOT NULL DEFAULT '{
                        "isOpen": true,
                        "closedMessage": "Registrations are currently closed for this event.",
                        "maxResponses": null,
                        "limitOneResponse": true,
                        "allowEditResponse": false,
                        "requireLogin": true,
                        "showProgressBar": true,
                        "confirmationMessage": "Your registration has been submitted successfully!",
                        "notifyOnRegistration": true
                    }'::jsonb,
                    structure JSONB NOT NULL DEFAULT '{"sections": []}'::jsonb,
                    is_published BOOLEAN NOT NULL DEFAULT true,
                    schema_version INT NOT NULL DEFAULT 1,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    CONSTRAINT unique_event_form UNIQUE (event_id)
                );

                CREATE INDEX IF NOT EXISTS idx_club_event_forms_event
                    ON public.club_event_forms(event_id);
                CREATE INDEX IF NOT EXISTS idx_club_event_forms_club
                    ON public.club_event_forms(club_id);

                ALTER TABLE public.club_event_forms
                    ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'draft',
                    ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
                    ADD COLUMN IF NOT EXISTS current_draft_version_id UUID,
                    ADD COLUMN IF NOT EXISTS published_version_id UUID,
                    ADD COLUMN IF NOT EXISTS default_settings JSONB NOT NULL DEFAULT '{
                        "isOpen": true,
                        "closedMessage": "Registrations are currently closed for this event.",
                        "maxResponses": null,
                        "limitOneResponse": true,
                        "allowEditResponse": false,
                        "requireLogin": true,
                        "showProgressBar": true,
                        "confirmationMessage": "Your registration has been submitted successfully!",
                        "notifyOnRegistration": true
                    }'::jsonb,
                    ADD COLUMN IF NOT EXISTS version_count INT NOT NULL DEFAULT 1,
                    ADD COLUMN IF NOT EXISTS published_at TIMESTAMPTZ;

                CREATE TABLE IF NOT EXISTS public.club_event_form_versions (
                    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                    form_id UUID NOT NULL REFERENCES public.club_event_forms(id) ON DELETE CASCADE,
                    event_id UUID NOT NULL REFERENCES public.club_events(id) ON DELETE CASCADE,
                    version_number INT NOT NULL,
                    title TEXT NOT NULL,
                    description TEXT,
                    header_image_url TEXT,
                    header_image_public_id TEXT,
                    structure JSONB NOT NULL DEFAULT '{"sections": []}'::jsonb,
                    settings JSONB NOT NULL DEFAULT '{}'::jsonb,
                    theme_settings JSONB NOT NULL DEFAULT '{}'::jsonb,
                    change_summary TEXT,
                    is_published BOOLEAN NOT NULL DEFAULT false,
                    published_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
                    created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    published_at TIMESTAMPTZ,
                    CONSTRAINT unique_form_version UNIQUE (form_id, version_number)
                );

                CREATE INDEX IF NOT EXISTS idx_club_event_form_versions_form
                    ON public.club_event_form_versions(form_id);
                CREATE INDEX IF NOT EXISTS idx_club_event_form_versions_event
                    ON public.club_event_form_versions(event_id);
                CREATE INDEX IF NOT EXISTS idx_club_event_form_versions_published
                    ON public.club_event_form_versions(form_id, is_published);

                ALTER TABLE public.club_event_registrations
                    ADD COLUMN IF NOT EXISTS form_id UUID REFERENCES public.club_event_forms(id) ON DELETE SET NULL,
                    ADD COLUMN IF NOT EXISTS form_version_id UUID REFERENCES public.club_event_form_versions(id) ON DELETE SET NULL,
                    ADD COLUMN IF NOT EXISTS form_response JSONB DEFAULT '{}'::jsonb,
                    ADD COLUMN IF NOT EXISTS answers JSONB DEFAULT '{}'::jsonb,
                    ADD COLUMN IF NOT EXISTS file_attachments JSONB DEFAULT '[]'::jsonb,
                    ADD COLUMN IF NOT EXISTS idempotency_key TEXT,
                    ADD COLUMN IF NOT EXISTS quiz_score NUMERIC(7,2) DEFAULT NULL,
                    ADD COLUMN IF NOT EXISTS quiz_max_score NUMERIC(7,2) DEFAULT NULL,
                    ADD COLUMN IF NOT EXISTS quiz_graded_answers JSONB DEFAULT NULL,
                    ADD COLUMN IF NOT EXISTS quiz_grades_released BOOLEAN DEFAULT FALSE,
                    ADD COLUMN IF NOT EXISTS last_updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP;

                CREATE INDEX IF NOT EXISTS idx_club_event_registrations_form
                    ON public.club_event_registrations(form_id);
                CREATE INDEX IF NOT EXISTS idx_club_event_registrations_version
                    ON public.club_event_registrations(form_version_id);
                CREATE INDEX IF NOT EXISTS idx_club_event_registrations_idempotency
                    ON public.club_event_registrations(idempotency_key) WHERE idempotency_key IS NOT NULL;
                CREATE INDEX IF NOT EXISTS idx_club_event_registrations_event_user
                    ON public.club_event_registrations(event_id, user_id);

                CREATE TABLE IF NOT EXISTS public.club_form_media_assets (
                    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                    form_id UUID REFERENCES public.club_event_forms(id) ON DELETE CASCADE,
                    event_id UUID REFERENCES public.club_events(id) ON DELETE CASCADE,
                    uploader_user_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
                    public_id TEXT NOT NULL UNIQUE,
                    secure_url TEXT NOT NULL,
                    resource_type TEXT NOT NULL DEFAULT 'image',
                    format TEXT,
                    bytes INT,
                    width INT,
                    height INT,
                    asset_purpose TEXT NOT NULL DEFAULT 'question_image',
                    question_id TEXT,
                    response_id UUID REFERENCES public.club_event_registrations(id) ON DELETE SET NULL,
                    metadata JSONB DEFAULT '{}'::jsonb,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
                );

                CREATE INDEX IF NOT EXISTS idx_club_form_media_assets_form
                    ON public.club_form_media_assets(form_id);
                CREATE INDEX IF NOT EXISTS idx_club_form_media_assets_event
                    ON public.club_form_media_assets(event_id);
                CREATE INDEX IF NOT EXISTS idx_club_form_media_assets_response
                    ON public.club_form_media_assets(response_id);

                -- Student Response Drafts and Autosave Table
                CREATE TABLE IF NOT EXISTS public.club_event_response_drafts (
                    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                    event_id UUID NOT NULL REFERENCES public.club_events(id) ON DELETE CASCADE,
                    form_id UUID REFERENCES public.club_event_forms(id) ON DELETE CASCADE,
                    form_version_id UUID REFERENCES public.club_event_form_versions(id) ON DELETE SET NULL,
                    user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
                    answers JSONB NOT NULL DEFAULT '{}'::jsonb,
                    file_attachments JSONB NOT NULL DEFAULT '[]'::jsonb,
                    current_section_index INT NOT NULL DEFAULT 0,
                    section_history JSONB NOT NULL DEFAULT '[0]'::jsonb,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    CONSTRAINT unique_user_event_draft UNIQUE (event_id, user_id)
                );

                CREATE INDEX IF NOT EXISTS idx_club_event_response_drafts_user_event
                    ON public.club_event_response_drafts(user_id, event_id);
                CREATE INDEX IF NOT EXISTS idx_club_event_response_drafts_event_version
                    ON public.club_event_response_drafts(event_id, form_version_id);

                -- Migration 035: Pan India & Campus-Only Event Scope and Institution Snapshots
                ALTER TABLE public.club_events 
                    ADD COLUMN IF NOT EXISTS scope VARCHAR(20) NOT NULL DEFAULT 'CAMPUS';
                CREATE INDEX IF NOT EXISTS idx_club_events_scope 
                    ON public.club_events(scope);
                CREATE INDEX IF NOT EXISTS idx_club_events_scope_status 
                    ON public.club_events(scope, status);

                ALTER TABLE public.club_event_registrations
                    ADD COLUMN IF NOT EXISTS institution_id UUID REFERENCES public.institutions(id) ON DELETE SET NULL,
                    ADD COLUMN IF NOT EXISTS institution_name VARCHAR(500),
                    ADD COLUMN IF NOT EXISTS university_name VARCHAR(500),
                    ADD COLUMN IF NOT EXISTS campus_name VARCHAR(255),
                    ADD COLUMN IF NOT EXISTS institution_city VARCHAR(150),
                    ADD COLUMN IF NOT EXISTS institution_state VARCHAR(100),
                    ADD COLUMN IF NOT EXISTS institution_verification_status VARCHAR(50) DEFAULT 'unverified',
                    ADD COLUMN IF NOT EXISTS is_unlisted_institution BOOLEAN DEFAULT false;

                CREATE INDEX IF NOT EXISTS idx_club_event_reg_institution 
                    ON public.club_event_registrations(institution_id);
                CREATE INDEX IF NOT EXISTS idx_club_event_reg_state 
                    ON public.club_event_registrations(institution_state);

                -- Migration 036: Club Credibility Engine Snapshots, Ledger & Appeals
                CREATE TABLE IF NOT EXISTS public.club_credibility_snapshots (
                    club_id UUID PRIMARY KEY REFERENCES public.verified_clubs(id) ON DELETE CASCADE,
                    current_score NUMERIC(5,2) NOT NULL DEFAULT 50.00 CHECK (current_score >= 0 AND current_score <= 100),
                    lifetime_score NUMERIC(5,2) NOT NULL DEFAULT 50.00 CHECK (lifetime_score >= 0 AND lifetime_score <= 100),
                    recent_score NUMERIC(5,2) NOT NULL DEFAULT 50.00 CHECK (recent_score >= 0 AND recent_score <= 100),
                    score_level VARCHAR(20) NOT NULL DEFAULT 'developing',
                    confidence_level VARCHAR(20) NOT NULL DEFAULT 'low',
                    is_provisional BOOLEAN NOT NULL DEFAULT true,
                    total_verified_events INT NOT NULL DEFAULT 0,
                    total_verified_incidents INT NOT NULL DEFAULT 0,
                    successful_event_streak INT NOT NULL DEFAULT 0,
                    total_evidence_weight NUMERIC(8,2) NOT NULL DEFAULT 0,
                    dimensional_scores JSONB NOT NULL DEFAULT '{"eventDelivery":50,"scheduleReliability":50,"communication":50,"participantExperience":50,"cancellationReliability":50,"certificateIntegrity":50}'::jsonb,
                    scoring_version VARCHAR(20) NOT NULL DEFAULT 'v1.0',
                    last_calculated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
                );

                CREATE TABLE IF NOT EXISTS public.club_credibility_ledger (
                    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                    club_id UUID NOT NULL REFERENCES public.verified_clubs(id) ON DELETE CASCADE,
                    event_id UUID REFERENCES public.club_events(id) ON DELETE SET NULL,
                    source_action VARCHAR(50) NOT NULL,
                    reason_code VARCHAR(60) NOT NULL,
                    outcome_quality NUMERIC(5,2) NOT NULL CHECK (outcome_quality >= 0 AND outcome_quality <= 100),
                    evidence_weight NUMERIC(5,2) NOT NULL,
                    score_before NUMERIC(5,2) NOT NULL,
                    score_after NUMERIC(5,2) NOT NULL,
                    score_delta NUMERIC(5,2) NOT NULL,
                    evidence_confidence NUMERIC(3,2) NOT NULL DEFAULT 1.00,
                    factor_breakdown JSONB NOT NULL DEFAULT '{}'::jsonb,
                    evidence_references JSONB DEFAULT '{}'::jsonb,
                    status VARCHAR(20) NOT NULL DEFAULT 'confirmed',
                    reversal_reference_id UUID REFERENCES public.club_credibility_ledger(id) ON DELETE SET NULL,
                    actor_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
                    actor_type VARCHAR(20) NOT NULL DEFAULT 'club_admin',
                    idempotency_key VARCHAR(128) UNIQUE,
                    scoring_version VARCHAR(20) NOT NULL DEFAULT 'v1.0',
                    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    finalised_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
                );

                CREATE INDEX IF NOT EXISTS idx_credibility_ledger_club_created
                    ON public.club_credibility_ledger(club_id, created_at DESC);
                CREATE INDEX IF NOT EXISTS idx_credibility_ledger_event
                    ON public.club_credibility_ledger(event_id);

                CREATE TABLE IF NOT EXISTS public.club_credibility_appeals (
                    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                    club_id UUID NOT NULL REFERENCES public.verified_clubs(id) ON DELETE CASCADE,
                    ledger_id UUID NOT NULL REFERENCES public.club_credibility_ledger(id) ON DELETE CASCADE,
                    reason TEXT NOT NULL,
                    evidence_attachments JSONB DEFAULT '[]'::jsonb,
                    appeal_status VARCHAR(20) NOT NULL DEFAULT 'pending',
                    reviewer_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
                    review_decision VARCHAR(20),
                    reviewer_reason TEXT,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    reviewed_at TIMESTAMPTZ
                );

                CREATE INDEX IF NOT EXISTS idx_credibility_appeals_club
                    ON public.club_credibility_appeals(club_id, created_at DESC);

                -- Migration 037: Immutable Event Creation History for Cooldown Rate Limiting
                CREATE TABLE IF NOT EXISTS public.club_event_creation_history (
                    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                    club_id UUID NOT NULL REFERENCES public.verified_clubs(id) ON DELETE CASCADE,
                    event_id UUID,
                    scope VARCHAR(32) NOT NULL,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
                );
                CREATE INDEX IF NOT EXISTS idx_club_creation_hist_club_scope 
                    ON public.club_event_creation_history(club_id, scope, created_at DESC);

                -- Migration 038: User Projects Showcase System & 4-Project Atomic Cap
                CREATE TABLE IF NOT EXISTS public.user_projects (
                    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                    user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
                    title VARCHAR(150) NOT NULL,
                    slug VARCHAR(180) NOT NULL,
                    tagline VARCHAR(255),
                    description TEXT,
                    category VARCHAR(50) DEFAULT 'Full-Stack',
                    status VARCHAR(20) DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
                    is_published BOOLEAN DEFAULT false,
                    is_pinned BOOLEAN DEFAULT false,
                    display_order INT NOT NULL DEFAULT 0,
                    repo_url TEXT NULL,
                    repo_name VARCHAR(150) NULL,
                    repo_stars INT DEFAULT 0,
                    repo_forks INT DEFAULT 0,
                    repo_license VARCHAR(100) NULL,
                    repo_language VARCHAR(60) NULL,
                    repo_pushed_at TIMESTAMPTZ NULL,
                    live_url TEXT NULL,
                    demo_video_url TEXT NULL,
                    documentation_url TEXT NULL,
                    image_url TEXT NULL,
                    gallery_images JSONB DEFAULT '[]'::jsonb,
                    technologies JSONB DEFAULT '[]'::jsonb,
                    features JSONB DEFAULT '[]'::jsonb,
                    external_links JSONB DEFAULT '[]'::jsonb,
                    architecture_notes TEXT NULL,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
                );
                CREATE INDEX IF NOT EXISTS idx_user_projects_user_id ON public.user_projects(user_id);
                CREATE INDEX IF NOT EXISTS idx_user_projects_user_order ON public.user_projects(user_id, display_order ASC, created_at DESC);
                CREATE INDEX IF NOT EXISTS idx_user_projects_published ON public.user_projects(user_id, is_published);
                CREATE UNIQUE INDEX IF NOT EXISTS idx_user_projects_user_slug ON public.user_projects(user_id, slug);

                -- Migration 039: Club Event Team Registrations, Member Rosters & Invitations
                ALTER TABLE public.club_events 
                    ADD COLUMN IF NOT EXISTS is_team_event BOOLEAN NOT NULL DEFAULT false,
                    ADD COLUMN IF NOT EXISTS min_team_size INTEGER NOT NULL DEFAULT 1,
                    ADD COLUMN IF NOT EXISTS max_team_size INTEGER NOT NULL DEFAULT 4;

                CREATE TABLE IF NOT EXISTS public.club_event_teams (
                    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                    event_id UUID NOT NULL REFERENCES public.club_events(id) ON DELETE CASCADE,
                    club_id UUID NOT NULL REFERENCES public.verified_clubs(id) ON DELETE CASCADE,
                    name VARCHAR(100) NOT NULL,
                    code VARCHAR(20) NOT NULL UNIQUE,
                    leader_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
                    status VARCHAR(30) NOT NULL DEFAULT 'forming',
                    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
                );

                CREATE UNIQUE INDEX IF NOT EXISTS idx_club_event_teams_event_name_lower 
                    ON public.club_event_teams (event_id, LOWER(name));
                CREATE INDEX IF NOT EXISTS idx_club_event_teams_event_leader 
                    ON public.club_event_teams (event_id, leader_id);

                CREATE TABLE IF NOT EXISTS public.club_event_team_members (
                    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                    team_id UUID NOT NULL REFERENCES public.club_event_teams(id) ON DELETE CASCADE,
                    event_id UUID NOT NULL REFERENCES public.club_events(id) ON DELETE CASCADE,
                    user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
                    role VARCHAR(20) NOT NULL DEFAULT 'member',
                    joined_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
                );

                CREATE UNIQUE INDEX IF NOT EXISTS idx_club_event_team_members_event_user 
                    ON public.club_event_team_members (event_id, user_id);
                CREATE INDEX IF NOT EXISTS idx_club_event_team_members_team 
                    ON public.club_event_team_members (team_id);

                CREATE TABLE IF NOT EXISTS public.club_event_team_invitations (
                    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                    team_id UUID NOT NULL REFERENCES public.club_event_teams(id) ON DELETE CASCADE,
                    event_id UUID NOT NULL REFERENCES public.club_events(id) ON DELETE CASCADE,
                    inviter_user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
                    invitee_user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
                    status VARCHAR(20) NOT NULL DEFAULT 'pending',
                    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    responded_at TIMESTAMPTZ
                );

                CREATE INDEX IF NOT EXISTS idx_club_event_team_invites_invitee 
                    ON public.club_event_team_invitations (invitee_user_id, status);
                CREATE INDEX IF NOT EXISTS idx_club_event_team_invites_team 
                    ON public.club_event_team_invitations (team_id, status);

                ALTER TABLE public.club_event_registrations 
                    ADD COLUMN IF NOT EXISTS team_id UUID REFERENCES public.club_event_teams(id) ON DELETE SET NULL,
                    ADD COLUMN IF NOT EXISTS team_role VARCHAR(20) DEFAULT NULL;
            END $$;
        `);

        // College Verification (Migration 031)
        await pool.query(`
            CREATE TABLE IF NOT EXISTS public.college_verifications (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
                college_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
                status VARCHAR(30) NOT NULL DEFAULT 'PENDING' CHECK (
                    status IN ('NOT_VERIFIED', 'PENDING', 'PROCESSING', 'APPROVED', 'REJECTED', 'INVALIDATED')
                ),
                document_type VARCHAR(50) NOT NULL,
                document_paths JSONB NOT NULL DEFAULT '[]'::jsonb,
                extracted_data JSONB NOT NULL DEFAULT '{}'::jsonb,
                student_name VARCHAR(255) NULL,
                enrollment_number VARCHAR(100) NULL,
                course_name VARCHAR(255) NULL,
                academic_year VARCHAR(100) NULL,
                institution_email VARCHAR(255) NULL,
                email_verified_at TIMESTAMPTZ NULL,
                phone_number VARCHAR(30) NULL,
                phone_verified_at TIMESTAMPTZ NULL,
                ocr_confidence NUMERIC(5,2) DEFAULT 0.00,
                reviewed_by UUID NULL REFERENCES public.users(id) ON DELETE SET NULL,
                reviewed_at TIMESTAMPTZ NULL,
                rejection_reason TEXT NULL,
                reviewer_notes TEXT NULL,
                created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
            );

            CREATE UNIQUE INDEX IF NOT EXISTS idx_college_verifications_active_user 
                ON public.college_verifications(user_id) 
                WHERE status IN ('PENDING', 'PROCESSING');

            CREATE UNIQUE INDEX IF NOT EXISTS idx_college_verifications_approved_user 
                ON public.college_verifications(user_id) 
                WHERE status = 'APPROVED';

            CREATE INDEX IF NOT EXISTS idx_college_verifications_user ON public.college_verifications(user_id, created_at DESC);
            CREATE INDEX IF NOT EXISTS idx_college_verifications_college ON public.college_verifications(college_id);
            CREATE INDEX IF NOT EXISTS idx_college_verifications_status_created ON public.college_verifications(status, created_at DESC);

            CREATE TABLE IF NOT EXISTS public.college_verification_email_tokens (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                verification_id UUID NULL REFERENCES public.college_verifications(id) ON DELETE CASCADE,
                user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
                institution_email VARCHAR(255) NOT NULL,
                token_hash VARCHAR(64) NOT NULL,
                status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'verified', 'expired')),
                expires_at TIMESTAMPTZ NOT NULL,
                verified_at TIMESTAMPTZ NULL,
                created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS public.college_verification_phone_otps (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                verification_id UUID NULL REFERENCES public.college_verifications(id) ON DELETE CASCADE,
                user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
                phone VARCHAR(30) NOT NULL,
                otp_hash VARCHAR(64) NOT NULL,
                status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'verified', 'expired')),
                attempts INT DEFAULT 0,
                expires_at TIMESTAMPTZ NOT NULL,
                verified_at TIMESTAMPTZ NULL,
                created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
            );

            ALTER TABLE public.users 
                ADD COLUMN IF NOT EXISTS is_college_verified BOOLEAN DEFAULT false,
                ADD COLUMN IF NOT EXISTS college_verified_at TIMESTAMPTZ NULL;
        `);

        // Migration 061: Event Lifecycle, Stages, Submissions & Evaluation Engine
        await pool.query(`
            CREATE TABLE IF NOT EXISTS public.club_event_stages (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                event_id UUID NOT NULL REFERENCES public.club_events(id) ON DELETE CASCADE,
                club_id UUID NOT NULL REFERENCES public.verified_clubs(id) ON DELETE CASCADE,
                name VARCHAR(200) NOT NULL,
                type VARCHAR(50) NOT NULL DEFAULT 'custom',
                description TEXT,
                instructions TEXT,
                stage_order INT NOT NULL DEFAULT 1,
                starts_at TIMESTAMPTZ NOT NULL,
                ends_at TIMESTAMPTZ NOT NULL,
                timezone VARCHAR(50) NOT NULL DEFAULT 'Asia/Kolkata',
                status VARCHAR(30) NOT NULL DEFAULT 'scheduled',
                eligibility_type VARCHAR(50) NOT NULL DEFAULT 'all_registered',
                eligible_team_ids JSONB DEFAULT '[]'::jsonb,
                eligible_user_ids JSONB DEFAULT '[]'::jsonb,
                action_type VARCHAR(50) NOT NULL DEFAULT 'none',
                requirements JSONB NOT NULL DEFAULT '{
                    "allowResubmission": true,
                    "maxSubmissions": 1,
                    "teamSubmissionOnly": false,
                    "leaderOnlySubmit": true,
                    "allMembersCanView": true,
                    "lateSubmissionPolicy": "disallow",
                    "requireApprovalToAdvance": false
                }'::jsonb,
                banner_url TEXT,
                created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
            );

            CREATE INDEX IF NOT EXISTS idx_event_stages_event_order 
                ON public.club_event_stages(event_id, stage_order);
            CREATE INDEX IF NOT EXISTS idx_event_stages_status_dates 
                ON public.club_event_stages(status, starts_at, ends_at);

            CREATE TABLE IF NOT EXISTS public.club_event_stage_forms (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                stage_id UUID NOT NULL REFERENCES public.club_event_stages(id) ON DELETE CASCADE,
                event_id UUID NOT NULL REFERENCES public.club_events(id) ON DELETE CASCADE,
                title TEXT NOT NULL,
                description TEXT,
                fields JSONB NOT NULL DEFAULT '[]'::jsonb,
                allowed_file_types JSONB DEFAULT '["pdf","png","jpg","jpeg","docx","pptx","zip"]'::jsonb,
                max_file_size_bytes BIGINT DEFAULT 26214400,
                max_files INT DEFAULT 5,
                created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
                CONSTRAINT unique_stage_form UNIQUE (stage_id)
            );

            CREATE INDEX IF NOT EXISTS idx_event_stage_forms_stage 
                ON public.club_event_stage_forms(stage_id);

            CREATE TABLE IF NOT EXISTS public.club_event_stage_submissions (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                stage_id UUID NOT NULL REFERENCES public.club_event_stages(id) ON DELETE CASCADE,
                event_id UUID NOT NULL REFERENCES public.club_events(id) ON DELETE CASCADE,
                registration_id UUID NOT NULL REFERENCES public.club_event_registrations(id) ON DELETE CASCADE,
                team_id UUID REFERENCES public.club_event_teams(id) ON DELETE SET NULL,
                user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
                title VARCHAR(300),
                description TEXT,
                answers JSONB DEFAULT '{}'::jsonb,
                github_url TEXT,
                live_url TEXT,
                video_url TEXT,
                status VARCHAR(30) NOT NULL DEFAULT 'submitted',
                version INT NOT NULL DEFAULT 1,
                receipt_code VARCHAR(50) NOT NULL DEFAULT ('SUB-' || upper(substr(md5(random()::text), 1, 8))),
                submitted_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
                CONSTRAINT unique_participant_stage_submission UNIQUE (stage_id, registration_id)
            );

            CREATE INDEX IF NOT EXISTS idx_stage_submissions_stage_status 
                ON public.club_event_stage_submissions(stage_id, status);

            CREATE TABLE IF NOT EXISTS public.club_event_submission_assets (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                submission_id UUID NOT NULL REFERENCES public.club_event_stage_submissions(id) ON DELETE CASCADE,
                stage_id UUID NOT NULL REFERENCES public.club_event_stages(id) ON DELETE CASCADE,
                event_id UUID NOT NULL REFERENCES public.club_events(id) ON DELETE CASCADE,
                user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
                cloudinary_public_id TEXT NOT NULL,
                cloudinary_url TEXT NOT NULL,
                cloudinary_secure_url TEXT NOT NULL,
                original_filename TEXT NOT NULL,
                file_format VARCHAR(20) NOT NULL,
                mime_type VARCHAR(100),
                file_size_bytes BIGINT NOT NULL DEFAULT 0,
                resource_type VARCHAR(30) NOT NULL DEFAULT 'raw',
                created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
            );

            CREATE INDEX IF NOT EXISTS idx_submission_assets_submission 
                ON public.club_event_submission_assets(submission_id);

            CREATE TABLE IF NOT EXISTS public.club_event_judging_criteria (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                stage_id UUID NOT NULL REFERENCES public.club_event_stages(id) ON DELETE CASCADE,
                event_id UUID NOT NULL REFERENCES public.club_events(id) ON DELETE CASCADE,
                title VARCHAR(200) NOT NULL,
                description TEXT,
                max_score NUMERIC(5,2) NOT NULL DEFAULT 10.00,
                weight_percent NUMERIC(5,2) NOT NULL DEFAULT 25.00,
                sort_order INT NOT NULL DEFAULT 1,
                created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
            );

            CREATE INDEX IF NOT EXISTS idx_judging_criteria_stage 
                ON public.club_event_judging_criteria(stage_id, sort_order);

            CREATE TABLE IF NOT EXISTS public.club_event_judges (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                event_id UUID NOT NULL REFERENCES public.club_events(id) ON DELETE CASCADE,
                stage_id UUID REFERENCES public.club_event_stages(id) ON DELETE CASCADE,
                user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
                name VARCHAR(150),
                email VARCHAR(255),
                role VARCHAR(50) DEFAULT 'judge',
                created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
                CONSTRAINT unique_judge_stage UNIQUE (stage_id, user_id)
            );

            CREATE TABLE IF NOT EXISTS public.club_event_evaluations (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                stage_id UUID NOT NULL REFERENCES public.club_event_stages(id) ON DELETE CASCADE,
                submission_id UUID NOT NULL REFERENCES public.club_event_stage_submissions(id) ON DELETE CASCADE,
                judge_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
                scores JSONB NOT NULL DEFAULT '{}'::jsonb,
                total_score NUMERIC(7,2) NOT NULL DEFAULT 0,
                weighted_score NUMERIC(7,2) NOT NULL DEFAULT 0,
                feedback TEXT,
                private_notes TEXT,
                status VARCHAR(30) NOT NULL DEFAULT 'submitted',
                evaluated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
                CONSTRAINT unique_judge_submission UNIQUE (submission_id, judge_id)
            );

            CREATE TABLE IF NOT EXISTS public.club_event_stage_advancements (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                event_id UUID NOT NULL REFERENCES public.club_events(id) ON DELETE CASCADE,
                from_stage_id UUID NOT NULL REFERENCES public.club_event_stages(id) ON DELETE CASCADE,
                to_stage_id UUID NOT NULL REFERENCES public.club_event_stages(id) ON DELETE CASCADE,
                registration_id UUID NOT NULL REFERENCES public.club_event_registrations(id) ON DELETE CASCADE,
                team_id UUID REFERENCES public.club_event_teams(id) ON DELETE SET NULL,
                status VARCHAR(30) NOT NULL DEFAULT 'shortlisted',
                rank INT,
                award_title VARCHAR(150),
                notes TEXT,
                created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
                CONSTRAINT unique_stage_advancement UNIQUE (from_stage_id, to_stage_id, registration_id)
            );

            CREATE TABLE IF NOT EXISTS public.club_event_communication_logs (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                event_id UUID NOT NULL REFERENCES public.club_events(id) ON DELETE CASCADE,
                stage_id UUID REFERENCES public.club_event_stages(id) ON DELETE SET NULL,
                trigger_type VARCHAR(50) NOT NULL,
                recipient_email VARCHAR(255) NOT NULL,
                recipient_user_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
                subject TEXT NOT NULL,
                idempotency_key VARCHAR(255) UNIQUE NOT NULL,
                status VARCHAR(30) NOT NULL DEFAULT 'sent',
                provider_message_id TEXT,
                error_message TEXT,
                sent_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
            );

            CREATE INDEX IF NOT EXISTS idx_comm_logs_event 
                ON public.club_event_communication_logs(event_id, trigger_type);
            CREATE INDEX IF NOT EXISTS idx_comm_logs_idempotency 
                ON public.club_event_communication_logs(idempotency_key);

            CREATE TABLE IF NOT EXISTS public.club_event_audit_logs (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                event_id UUID NOT NULL REFERENCES public.club_events(id) ON DELETE CASCADE,
                stage_id UUID REFERENCES public.club_event_stages(id) ON DELETE SET NULL,
                actor_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
                action VARCHAR(100) NOT NULL,
                entity_type VARCHAR(50) NOT NULL,
                entity_id VARCHAR(100),
                old_state JSONB,
                new_state JSONB,
                created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
            );

            CREATE INDEX IF NOT EXISTS idx_event_audit_logs_event 
                ON public.club_event_audit_logs(event_id, created_at DESC);

            -- Migration 061 (Shares) & 063-065: Club Event Shares & Analytics
            CREATE TABLE IF NOT EXISTS public.club_event_shares (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                event_id UUID NOT NULL REFERENCES public.club_events(id) ON DELETE CASCADE,
                user_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
                idempotency_key VARCHAR(128) NOT NULL,
                platform VARCHAR(50) NOT NULL DEFAULT 'web_share',
                share_type VARCHAR(32) NOT NULL DEFAULT 'external',
                recipient_user_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
                account_type VARCHAR(32) NOT NULL DEFAULT 'personal',
                created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
                CONSTRAINT unique_event_share_idempotency UNIQUE (event_id, idempotency_key)
            );

            CREATE INDEX IF NOT EXISTS idx_club_event_shares_event ON public.club_event_shares(event_id);
            CREATE INDEX IF NOT EXISTS idx_club_event_shares_created ON public.club_event_shares(created_at);
            CREATE INDEX IF NOT EXISTS idx_club_event_shares_user ON public.club_event_shares(user_id);
            CREATE INDEX IF NOT EXISTS idx_club_event_shares_event_type ON public.club_event_shares(event_id, share_type);
            CREATE INDEX IF NOT EXISTS idx_club_event_shares_recipient ON public.club_event_shares(recipient_user_id) WHERE recipient_user_id IS NOT NULL;
            CREATE INDEX IF NOT EXISTS idx_club_event_shares_account_type ON public.club_event_shares(account_type);
            CREATE INDEX IF NOT EXISTS idx_club_event_shares_public_count ON public.club_event_shares(event_id, share_type, account_type);
            CREATE UNIQUE INDEX IF NOT EXISTS idx_club_event_shares_unique_internal
                ON public.club_event_shares (event_id, user_id, recipient_user_id)
                WHERE share_type = 'internal' AND recipient_user_id IS NOT NULL;

            -- Migration 062: Fault-Tolerant Email Infrastructure
            CREATE TABLE IF NOT EXISTS public.email_outbox_campaigns (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                event_id UUID NULL,
                club_id UUID NULL,
                campaign_type VARCHAR(64) NOT NULL,
                title VARCHAR(255) NOT NULL,
                status VARCHAR(32) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED', 'CANCELLED')),
                total_recipients INTEGER NOT NULL DEFAULT 0,
                processed_recipients INTEGER NOT NULL DEFAULT 0,
                successful_recipients INTEGER NOT NULL DEFAULT 0,
                failed_recipients INTEGER NOT NULL DEFAULT 0,
                payload JSONB NOT NULL DEFAULT '{}'::jsonb,
                idempotency_key VARCHAR(255) NOT NULL UNIQUE,
                error_message TEXT NULL,
                created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
                updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
            );

            CREATE INDEX IF NOT EXISTS idx_email_campaigns_status 
                ON public.email_outbox_campaigns (status, created_at);
            CREATE INDEX IF NOT EXISTS idx_email_campaigns_event 
                ON public.email_outbox_campaigns (event_id) WHERE event_id IS NOT NULL;
            CREATE INDEX IF NOT EXISTS idx_email_campaigns_club 
                ON public.email_outbox_campaigns (club_id) WHERE club_id IS NOT NULL;

            CREATE TABLE IF NOT EXISTS public.email_delivery_jobs (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                campaign_id UUID NULL REFERENCES public.email_outbox_campaigns(id) ON DELETE SET NULL,
                event_id UUID NULL,
                user_id UUID NULL,
                recipient_email VARCHAR(255) NOT NULL,
                recipient_name VARCHAR(150) NULL,
                subject VARCHAR(255) NOT NULL,
                html_body TEXT NOT NULL,
                text_body TEXT NULL,
                email_type VARCHAR(64) NOT NULL,
                priority VARCHAR(20) NOT NULL DEFAULT 'NORMAL' CHECK (priority IN ('HIGH', 'NORMAL', 'LOW')),
                status VARCHAR(32) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'QUEUED', 'PROCESSING', 'RETRY_WAIT', 'SENT', 'DEAD_LETTER', 'CANCELLED')),
                attempts INTEGER NOT NULL DEFAULT 0,
                max_attempts INTEGER NOT NULL DEFAULT 8,
                next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now(),
                last_attempt_at TIMESTAMPTZ NULL,
                sent_at TIMESTAMPTZ NULL,
                failed_at TIMESTAMPTZ NULL,
                provider VARCHAR(32) NULL,
                provider_message_id VARCHAR(255) NULL,
                idempotency_key VARCHAR(255) NOT NULL UNIQUE,
                metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
                error_category VARCHAR(64) NULL,
                last_error TEXT NULL,
                locked_by VARCHAR(128) NULL,
                locked_at TIMESTAMPTZ NULL,
                created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
                updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
            );

            CREATE INDEX IF NOT EXISTS idx_email_jobs_status_next_attempt 
                ON public.email_delivery_jobs (status, next_attempt_at) 
                WHERE status IN ('PENDING', 'RETRY_WAIT');
            CREATE INDEX IF NOT EXISTS idx_email_jobs_campaign 
                ON public.email_delivery_jobs (campaign_id) WHERE campaign_id IS NOT NULL;
            CREATE INDEX IF NOT EXISTS idx_email_jobs_event 
                ON public.email_delivery_jobs (event_id) WHERE event_id IS NOT NULL;
            CREATE INDEX IF NOT EXISTS idx_email_jobs_user 
                ON public.email_delivery_jobs (user_id) WHERE user_id IS NOT NULL;
            CREATE INDEX IF NOT EXISTS idx_email_jobs_recipient 
                ON public.email_delivery_jobs (recipient_email);
            CREATE INDEX IF NOT EXISTS idx_email_jobs_type 
                ON public.email_delivery_jobs (email_type, status);

            CREATE TABLE IF NOT EXISTS public.email_delivery_attempts (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                job_id UUID NOT NULL REFERENCES public.email_delivery_jobs(id) ON DELETE CASCADE,
                attempt_number INTEGER NOT NULL,
                worker_id VARCHAR(128) NULL,
                started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
                completed_at TIMESTAMPTZ NULL,
                duration_ms INTEGER NULL,
                status VARCHAR(32) NOT NULL CHECK (status IN ('SUCCESS', 'TRANSIENT_FAILURE', 'PERMANENT_FAILURE', 'SYSTEMIC_FAILURE')),
                provider VARCHAR(32) NULL,
                provider_message_id VARCHAR(255) NULL,
                provider_response JSONB NULL,
                error_category VARCHAR(64) NULL,
                error_code VARCHAR(64) NULL,
                error_message TEXT NULL,
                next_retry_at TIMESTAMPTZ NULL,
                created_at TIMESTAMPTZ NOT NULL DEFAULT now()
            );

            CREATE INDEX IF NOT EXISTS idx_email_attempts_job 
                ON public.email_delivery_attempts (job_id, attempt_number);
            CREATE INDEX IF NOT EXISTS idx_email_attempts_created 
                ON public.email_delivery_attempts (created_at DESC);

            CREATE TABLE IF NOT EXISTS public.email_dead_letters (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                original_job_id UUID NULL,
                idempotency_key VARCHAR(255) NOT NULL UNIQUE,
                campaign_id UUID NULL,
                event_id UUID NULL,
                user_id UUID NULL,
                recipient_email VARCHAR(255) NOT NULL,
                email_type VARCHAR(64) NOT NULL,
                subject VARCHAR(255) NULL,
                payload JSONB NULL,
                failure_stage VARCHAR(64) NOT NULL,
                failure_category VARCHAR(64) NOT NULL,
                error_code VARCHAR(64) NULL,
                error_message TEXT NULL,
                error_stack TEXT NULL,
                total_attempts INTEGER NOT NULL DEFAULT 0,
                first_attempt_at TIMESTAMPTZ NULL,
                last_attempt_at TIMESTAMPTZ NULL,
                failed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
                provider VARCHAR(32) NULL,
                provider_message_id VARCHAR(255) NULL,
                provider_response JSONB NULL,
                recovered_at TIMESTAMPTZ NULL,
                recovered_by UUID NULL,
                discarded BOOLEAN NOT NULL DEFAULT false,
                discarded_at TIMESTAMPTZ NULL,
                discarded_reason TEXT NULL,
                created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
                updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
            );

            CREATE INDEX IF NOT EXISTS idx_email_dlq_category 
                ON public.email_dead_letters (failure_category, failed_at DESC);
            CREATE INDEX IF NOT EXISTS idx_email_dlq_recipient 
                ON public.email_dead_letters (recipient_email);
            CREATE INDEX IF NOT EXISTS idx_email_dlq_event 
                ON public.email_dead_letters (event_id) WHERE event_id IS NOT NULL;
            CREATE INDEX IF NOT EXISTS idx_email_dlq_recovered 
                ON public.email_dead_letters (recovered_at) WHERE recovered_at IS NULL;

            -- Migration 066: Add sponsors jsonb column to club_events
            ALTER TABLE public.club_events
                ADD COLUMN IF NOT EXISTS sponsors JSONB NOT NULL DEFAULT '[]'::jsonb;
        `);

        console.log("✅ Database schema verified for users, leaderboard_entries & user_links profile columns");
    } catch (error: any) {
        console.error(
            "❌ PostgreSQL connection failed:",
            sanitizeDatabaseError(error.message || String(error))
        );
        throw error;
    }
};

const isRetryableError = (error: any): boolean => {
    if (!error) return false;
    const msg = String(error.message || "").toLowerCase();
    const code = String(error.code || "").toUpperCase();
    return (
        msg.includes("timeout") ||
        msg.includes("connection terminated") ||
        msg.includes("connection reset") ||
        msg.includes("econnreset") ||
        msg.includes("etimedout") ||
        msg.includes("epipe") ||
        msg.includes("enotfound") ||
        msg.includes("eaddrnotavail") ||
        msg.includes("econnrefused") ||
        msg.includes("ehostunreach") ||
        code === "ENOTFOUND" ||
        code === "EADDRNOTAVAIL" ||
        code === "ECONNRESET" ||
        code === "ETIMEDOUT" ||
        code === "ECONNREFUSED" ||
        code === "EHOSTUNREACH" ||
        code === "57P01" || // admin_shutdown
        code === "57P02" || // crash_shutdown
        code === "57P03" || // cannot_connect_now
        code === "08006" || // connection_failure
        code === "08001" || // sqlclient_unable_to_establish_sqlconnection
        code === "08004"    // sqlserver_rejected_establishment_of_sqlconnection
    );
};

const isConnectionAcquisitionError = (error: any): boolean => {
    if (!error) return false;
    const msg = String(error.message || "").toLowerCase();
    return (
        msg.includes("timeout") ||
        msg.includes("connection terminated") ||
        msg.includes("connection reset") ||
        msg.includes("unexpectedly") ||
        msg.includes("econnreset") ||
        msg.includes("etimedout")
    );
};

const isReadOnlyQuery = (sql: string): boolean => {
    const trimmed = sql.trim().toUpperCase();
    return trimmed.startsWith("SELECT") || trimmed.startsWith("WITH");
};

export const query = async (
    text: string,
    params?: any[],
    // Retrying an arbitrary SQL statement can execute a committed mutation twice.
    // Callers may explicitly opt in for reads that are safe to retry.
    maxRetries = 0
): Promise<pg.QueryResult<any>> => {
    const started = performance.now();
    let attempt = 0;
    try {
        while (true) {
            try {
                return await pool.query(text, params);
            } catch (error: any) {
                attempt++;
                // Connection checkout errors or idempotent reads can safely retry
                const effectiveRetries = maxRetries > 0
                    ? maxRetries
                    : (isConnectionAcquisitionError(error) || isReadOnlyQuery(text) ? 2 : 0);

                if (attempt <= effectiveRetries && isRetryableError(error)) {
                    const delayMs = attempt * 500;
                    console.warn(
                        `[Database] Transient query error (attempt ${attempt}/${effectiveRetries}): ${error.message}. Retrying in ${delayMs}ms...`
                    );
                    await new Promise((res) => setTimeout(res, delayMs));
                    continue;
                }
                throw error;
            }
        }
    } finally { recordDatabaseQuery(performance.now() - started); }
};

