BEGIN;

-- Accounts without a saved profile use the new default. Existing visibility choices are kept.
INSERT INTO public.educator_public_profiles (educator_id, public_id, visible, published_at)
SELECT e.id, gen_random_uuid(), true, statement_timestamp()
FROM public.educator_accounts e
WHERE e.status = 'active'
  AND e.deactivated_at IS NULL
  AND e.email_verified_at IS NOT NULL
  AND trim(e.creator_name) <> ''
  AND NOT EXISTS (
      SELECT 1 FROM public.educator_public_profiles p WHERE p.educator_id = e.id
  )
ON CONFLICT (educator_id) DO NOTHING;

COMMIT;
