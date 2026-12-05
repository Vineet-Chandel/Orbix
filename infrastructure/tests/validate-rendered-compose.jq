# Each assertion emits a targeted diagnostic, never environment values.
def require($service; $description; $condition):
  if $condition then true else error("FAIL: " + $target + "/" + $service + " rendered Compose: " + $description) end;

. as $app | .services as $s |
require("backend"; "immutable backend image reference mismatch"; ($s.backend.image | endswith(":" + $ref))) and
require("web"; "immutable web image reference mismatch"; ($s.web.image | endswith(":" + $ref))) and
require("migrate"; "migration image must match backend image"; $s.migrate.image == $s.backend.image) and
require("backend"; "backend env_file fixture missing"; $s.backend.environment.JWT_SECRET == "fixture-jwt") and
require("web"; "unrelated backend credentials leaked into SSR"; ($s.web.environment | (has("JWT_SECRET") or has("COOKIE_SECRET") or has("CSRF_SECRET") or has("ADMIN_PASSWORD_PEPPER") or has("RAZORPAY_KEY_SECRET") or has("GHCR_TOKEN") or has("REDIS_CACHE_URL")) | not)) and
require("web"; "trusted admin origin missing"; ($s.web.environment.ADMIN_ALLOWED_ORIGIN == (if $target == "production" then "https://admin.theorbix.world" else "https://admin-staging.theorbix.world" end))) and
require("web"; "metrics token missing"; $s.web.environment.METRICS_BEARER_TOKEN == "fixture-metrics") and
(if $target == "production" then
  require("web"; "production database URL or staging isolation mismatch"; (($s.web.environment.DATABASE_URL | endswith("/production")) and ($s.web.environment | has("STAGING_DATABASE_URL") | not)))
else
  require("web"; "staging database URL or production isolation mismatch"; (($s.web.environment.STAGING_DATABASE_URL | endswith("/staging")) and ($s.web.environment | has("DATABASE_URL") | not))) and
  require("web"; "staging SEO indexing must be disabled"; $s.web.environment.SEO_INDEXING_ENABLED == "false")
end) and
(if $target == "production" then "supabase-ca.crt" else "staging-db-ca.crt" end) as $ca |
(all(["backend", "web", "migrate"][];
  . as $service | $s[$service] as $svc |
  require($service; "DB_SSL must be true"; $svc.environment.DB_SSL == "true") and
  require($service; "DB_SSL_REJECT_UNAUTHORIZED must be true"; $svc.environment.DB_SSL_REJECT_UNAUTHORIZED == "true") and
  require($service; "DB_SSL_CA_PATH mismatch"; $svc.environment.DB_SSL_CA_PATH == ("/etc/ssl/orbix/" + $ca)) and
  ([$svc.volumes[]? | select(.target == ("/etc/ssl/orbix/" + $ca))] as $mounts |
    require($service; "expected exactly one CA mount"; ($mounts | length) == 1) and
    ($mounts[0] as $mount |
      require($service; "CA bind source or type mismatch"; ($mount.type == "bind" and $mount.source == ("/etc/orbix/" + $ca))) and
      require($service; "CA mount must be read-only"; $mount.read_only == true) and
      # Some Compose versions omit false-valued fields (or the whole empty
      # bind object). The independent YAML check MUST enforce explicit false.
      require($service; "bind.create_host_path must not enable or ambiguously specify automatic creation"; (if ($mount | has("bind")) then ($mount.bind | if type == "object" then (if has("create_host_path") then .create_host_path == false else true end) else false end) else true end))
    )
  )
)) and
require("backend"; "ClamAV dependency must wait for health"; $s.backend.depends_on.clamav.condition == "service_healthy") and
require("clamav"; "scanner port must not be published"; ($s.clamav.ports // [] | length == 0)) and
require("clamav"; "healthcheck must include signature-backed stream scan"; ($s.clamav.healthcheck.test | index("--stream") != null)) and
require("clamav"; "scanner egress network missing"; ($s.clamav.networks | keys | any(endswith("-scanner-egress")))) and
require("networks"; "scanner egress must not be internal"; ($app.networks | to_entries | any((.key | endswith("-scanner-egress")) and (.value.internal != true))))
