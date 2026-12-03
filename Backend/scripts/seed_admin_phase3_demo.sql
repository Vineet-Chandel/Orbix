\set ON_ERROR_STOP on
BEGIN;

DO $$
BEGIN
    IF current_database() <> 'orbix_phase3_demo'
       OR (inet_server_addr() IS NOT NULL AND host(inet_server_addr()) NOT IN ('127.0.0.1', '::1')) THEN
        RAISE EXCEPTION 'Phase 3 demonstration fixtures require the isolated loopback orbix_phase3_demo database.';
    END IF;
END;
$$;

INSERT INTO public.users
    (id, username, firstname, lastname, email, account_type, termsaccepted, is_email_verified, is_public, avatar_url, created_at)
VALUES
    ('70000000-0000-4000-8000-000000000001', 'demo-avery', '[Demo] Avery', 'North', 'demo-avery@example.invalid', 'personal', true, true, true, null, now() - interval '24 days'),
    ('70000000-0000-4000-8000-000000000002', 'demo-morgan', '[Demo] Morgan', 'Vale', 'demo-morgan@example.invalid', 'personal', true, false, false, null, now() - interval '5 days'),
    ('70000000-0000-4000-8000-000000000003', 'demo-orchard', '[Demo] Orchard', 'Club', 'demo-orchard@example.invalid', 'club', true, true, false, null, now() - interval '26 days'),
    ('70000000-0000-4000-8000-000000000004', 'demo-harbor', '[Demo] Harbor', 'Club', 'demo-harbor@example.invalid', 'club', true, true, false, null, now() - interval '3 days')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.account_statuses (user_id, standing, severity, public_reason)
VALUES ('70000000-0000-4000-8000-000000000002', 'suspended', 'medium', 'Fictional demonstration status')
ON CONFLICT (user_id) DO NOTHING;

INSERT INTO auth.users (id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
SELECT id, 'authenticated', 'authenticated', email, '{}'::jsonb, '{"demo":true}'::jsonb, now(), now()
FROM public.users WHERE id IN ('70000000-0000-4000-8000-000000000003','70000000-0000-4000-8000-000000000004')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.verified_clubs (id, auth_user_id, name, slug, category, college_name,
    college_city, college_state, created_at, verified_at)
VALUES ('70000000-0000-4000-8000-000000000010', '70000000-0000-4000-8000-000000000003',
    '[Demo] Orchard Computing Club', 'demo-orchard-computing', 'technology',
    'Example Institute', 'Example City', 'Example State', now() - interval '21 days', now() - interval '18 days')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.club_verification_requests (id, auth_user_id, club_name, college_name, college_city, college_state,
    club_category, contact_person_name, contact_person_role, contact_email,
    terms_accepted, terms_version, privacy_policy_accepted, privacy_policy_version, status, submitted_at)
VALUES ('70000000-0000-4000-8000-000000000011', '70000000-0000-4000-8000-000000000004',
    '[Demo] Harbor Robotics Club', 'Example Institute', 'Example City', 'Example State',
    'robotics', 'Fictional Organizer', 'Coordinator', 'demo-harbor@example.invalid',
    true, 'demo', true, 'demo', 'pending', now() - interval '2 days')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.club_events (id, club_id, title, slug, starts_at, ends_at, status, published_at, capacity, created_at)
VALUES
    ('70000000-0000-4000-8000-000000000020', '70000000-0000-4000-8000-000000000010',
     '[Demo] Design Workshop', 'demo-design-workshop', now() + interval '6 days', now() + interval '6 days 3 hours',
     'published', now() - interval '1 day', 80, now() - interval '2 days'),
    ('70000000-0000-4000-8000-000000000021', '70000000-0000-4000-8000-000000000010',
     '[Demo] Algorithms Lab', 'demo-algorithms-lab', now() - interval '3 days', now() - interval '3 days' + interval '2 hours',
     'completed', now() - interval '8 days', 45, now() - interval '9 days')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.educator_accounts (id, email, password_hash, first_name, last_name, username, email_verified_at,
    consent_version, status, created_at)
VALUES
    ('70000000-0000-4000-8000-000000000030', 'demo-avery@example.invalid', '!disabled-fixture-login!', '[Demo] Riley', 'Wren',
     'demo-riley', now() - interval '12 days', 'demo', 'active', now() - interval '12 days'),
    ('70000000-0000-4000-8000-000000000031', 'demo-jules@example.invalid', '!disabled-fixture-login!', '[Demo] Jules', 'Lake',
     'demo-jules', now() - interval '3 days', 'demo', 'active', now() - interval '3 days')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.educator_platform_accounts (id, educator_id, platform, reference)
VALUES
    ('70000000-0000-4000-8000-000000000032', '70000000-0000-4000-8000-000000000030',
     'website', 'https://educator-demo.example.invalid/'),
    ('70000000-0000-4000-8000-000000000033', '70000000-0000-4000-8000-000000000031',
     'website', 'https://educator-demo.example.invalid/')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.verified_educator_platforms (platform_account_id, platform, external_id, canonical_url, lookup_reference)
VALUES ('70000000-0000-4000-8000-000000000032', 'website', 'educator-demo.example.invalid',
    'https://educator-demo.example.invalid/', 'https://educator-demo.example.invalid/')
ON CONFLICT (platform_account_id) DO NOTHING;

UPDATE public.educator_accounts
SET primary_platform_id = '70000000-0000-4000-8000-000000000032'
WHERE id = '70000000-0000-4000-8000-000000000030'
AND primary_platform_id IS NULL;

-- Missing and rejected documents deliberately have no successful scan receipts.
INSERT INTO public.educator_notes (id, educator_id, title, subject, description, sample, price_paise, status,
    verification_requested_at, verification_rejected_at)
VALUES
    ('70000000-0000-4000-8000-000000000040', '70000000-0000-4000-8000-000000000030',
     '[Demo] Database Practice', 'Databases', 'Fictional note for inspecting a missing document receipt.',
     'Sample content for a fictional development listing.', 9900, 'unlisted', now() - interval '1 day', null),
    ('70000000-0000-4000-8000-000000000041', '70000000-0000-4000-8000-000000000030',
     '[Demo] Graph Exercises', 'Algorithms', 'Fictional note for inspecting a rejected submission.',
     'Sample content for a fictional development listing.', 14900, 'unlisted', null, now() - interval '2 days')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.club_certificates (id, club_id, user_id, event_id, title, certificate_type, recipient_name,
    credential_code, issue_date, is_revoked, status, revoked_at, revocation_reason)
VALUES
    ('70000000-0000-4000-8000-000000000050', '70000000-0000-4000-8000-000000000010',
     '70000000-0000-4000-8000-000000000001', '70000000-0000-4000-8000-000000000021',
     '[Demo] Lab Participation', 'participation', '[Demo] Avery North', 'DEMO-ONLY-NONPRODUCTION-050',
     now() - interval '2 days', false, 'issued', null, null),
    ('70000000-0000-4000-8000-000000000051', '70000000-0000-4000-8000-000000000010',
     '70000000-0000-4000-8000-000000000002', '70000000-0000-4000-8000-000000000021',
     '[Demo] Voided Participation', 'participation', '[Demo] Morgan Vale', 'DEMO-ONLY-NONPRODUCTION-051',
     now() - interval '2 days', true, 'revoked', now() - interval '1 day', 'Fictional revocation fixture')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.user_links (id, user_id, username, portal, portal_username, link,
    ownership_status, verified_at, verified_handle, sync_status, is_public)
VALUES
    ('70000000-0000-4000-8000-000000000060', '70000000-0000-4000-8000-000000000001', 'demo-avery',
     'github', 'orbix-fictional-demo', 'https://github.com/orbix-fictional-demo', 'VERIFIED', now() - interval '10 days',
     'orbix-fictional-demo', 'NOT_SYNCED', true),
    ('70000000-0000-4000-8000-000000000061', '70000000-0000-4000-8000-000000000002', 'demo-morgan',
     'github', 'orbix-fictional-demo', 'https://github.com/orbix-fictional-demo', 'CONNECTED_UNVERIFIED', null,
     null, 'NOT_SYNCED', false)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.leaderboard_entries (user_id, username, display_name, is_public, is_verified)
VALUES
    ('70000000-0000-4000-8000-000000000001', 'demo-avery', '[Demo] Avery North', true, true),
    ('70000000-0000-4000-8000-000000000002', 'demo-morgan', '[Demo] Morgan Vale', false, false)
ON CONFLICT (user_id) DO NOTHING;

COMMIT;
