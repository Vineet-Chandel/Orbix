# Fresh EC2 Production Installation, Restricted SSH & Failure Runbook

> **Pre-verified EC2 Baseline (Already Provisioned)**:
> Ubuntu `26.04.1 LTS` (`AMD64`), `3.7 GiB` RAM, `2 GiB` swap, `~23 GB` free storage, Docker Engine `29.10.1`, Docker Compose `5.8.1`, Docker Buildx `0.39.1`, Host **Nginx**, Host **Certbot**, Docker logging configured, and `/opt/orbix`, `/etc/orbix`, `/var/lib/orbix`, `/var/log/orbix` created cleanly with zero legacy source files or containers.
>
> **Safety Guarantee**: Zero AWS CLI, ECR, IAM, OIDC, or SSM dependencies are used. Only verified SSH + GHCR (`ghcr.io/vineet-chandel/...`) are required.

---

## Step 1 — Create Read-Only GHCR Pull Token & Restricted Deploy SSH Key (Local Workstation)

### A. Read-Only GHCR Token (`/etc/orbix/ghcr.token` on EC2)
Create a GitHub Personal Access Token (expiration <= 90 days) with **ONLY `read:packages`** scope (zero write/repo permissions). Never put package write tokens on production EC2.

### B. Dedicated Restricted SSH Deploy Keypair (NEVER Use Owner's Original EC2 `.pem` in GitHub!)
Generate an isolated Ed25519 deploy key solely for CI/CD releases:
```bash
ssh-keygen -t ed25519 -C "orbix-deploy-ci" -f ./orbix_deploy_ed25519 -N ""
```
Capture your EC2 server's verified SSH host fingerprint directly over your trusted operator connection:
```bash
ssh-keyscan -H -t ed25519 <EC2_PUBLIC_OR_TAILSCALE_IP> > ./orbix_known_hosts
ssh-keygen -l -f ./orbix_known_hosts   # Visually compare fingerprint against EC2 console / /etc/ssh/ssh_host_ed25519_key.pub!
```

---

## Step 2 — Deliver Runtime Files (Zero Source Code on EC2) & Bootstrap

Connect to EC2 once using **your owner recovery SSH key (`My IP` in AWS SG)**, upload ONLY the ops files (`compose.*.yaml` + `infrastructure/`), and run [`bootstrap.sh`](../../infrastructure/scripts/bootstrap.sh):

```bash
# Run from LOCAL workstation inside Orbix/ repo:
COPYFILE_DISABLE=1 tar -cf - \
  compose.production.yaml compose.staging.yaml compose.scanner-external.yaml \
  infrastructure/nginx infrastructure/redis infrastructure/clamav infrastructure/monitoring infrastructure/scripts \
  | gzip -9 | ssh -i ~/.ssh/owner-ec2.pem ubuntu@<EC2_IP> \
    'sudo mkdir -p /opt/orbix/runtime && sudo tar -xzf - -C /opt/orbix/runtime && sudo chmod +x /opt/orbix/runtime/infrastructure/scripts/*.sh'
```

Now SSH into EC2 as `ubuntu` and run bootstrap passing the **public** key from Step 1B:
```bash
DEPLOY_PUBKEY="$(cat <<'EOF'
ssh-ed25519 AAAA_REPLACE_WITH_CONTENTS_OF_ORBIX_DEPLOY_ED25519_PUB
EOF
)"

sudo bash /opt/orbix/runtime/infrastructure/scripts/bootstrap.sh --deploy-pubkey "$DEPLOY_PUBKEY"
```

What `bootstrap.sh` enforces cleanly:
- Creates restricted **`orbix-deploy`** Linux account (non-login `PermitTTY no`, `AllowTcpForwarding no`, `PasswordAuthentication no` in `/etc/ssh/sshd_config.d/99-orbix-deploy.conf`).
- Installs forced-command wrapper `/usr/local/bin/orbix-ssh-dispatch` on `~orbix-deploy/.ssh/authorized_keys` (`restrict,no-pty,command="..."`) so the SSH key can execute **ONLY** `deploy-bundle`, `rollback`, `healthcheck`, and `status` — never open a shell or read `/etc/orbix/`.
- Configures UFW (`80/tcp`, `443/tcp` open; `3000`, `4173`, `8080` explicitly denied externally; existing owner SSH rule untouched).
- Installs systemd 30s container-metrics textfile exporter + Certbot nginx auto-reload hook + log rotation under `/var/log/orbix/`.

---

## Step 3 — Populate Production Secrets Under `/etc/orbix/`

On EC2 (as root):
```bash
sudo install -d -m 0700 -o root -g root /etc/orbix

# 1. Store read-only GHCR pull token:
sudo sh -c 'umask 077 && cat > /etc/orbix/ghcr.token'   # paste read:packages PAT, Ctrl+D

# 2. Create production environment file from infrastructure/env/production.env.example:
sudo sh -c 'umask 077 && nano /etc/orbix/production.env'  # populate DB URL, secrets, Razorpay, Cloudinary, OAuth, Resend

# 3. Optional Grafana Cloud Alloy metrics config (from monitoring.env.example):
sudo sh -c 'umask 077 && nano /etc/orbix/monitoring.env'

# Enforce strict root-only permissions:
sudo chmod 0600 /etc/orbix/*
sudo chown root:root /etc/orbix/*
```

---

## Step 4 — Handling GitHub-Hosted Runner IP Variability Safely (Mandatory Choice)

Because standard GitHub-hosted runners (`ubuntu-24.04`) use changing public Azure IPs, opening AWS Security Group Port `22` to `0.0.0.0/0` is **never recommended**. Choose **one** clean mode:

| Connectivity Mode | Security Posture | Required Configuration |
| :--- | :--- | :--- |
| **Mode A: Tailscale Mesh VPN (Recommended for Auto-CD)** | **Best** — Port 22 stays **closed to the entire internet** (or restricted to owner static IP ONLY). GitHub Actions joins Tailscale ephemerally and SSHs over WireGuard to `orbix-deploy@<tailscale-ip>`. | Install Tailscale on EC2 (`curl -fsSL https://tailscale.com/install.sh \| sh && sudo tailscale up --ssh=false`), set `TAILSCALE_OAUTH_CLIENT_ID`, `TAILSCALE_OAUTH_SECRET`, `PROD_EC2_HOST=<tailscale-ip>`, `PROD_SSH_DEPLOY_ENABLED=true`. |
| **Mode B: Restricted Home-IP Manual Trigger (Default Safe Mode)** | **Zero inbound CI exposure** — Port 22 allows **only** your owner IP (`My IP`). CI still runs tests, builds, scans, and pushes immutable GHCR digests automatically; you paste the exact printed command from the GitHub Action Summary on your local machine! | Leave `PROD_SSH_DEPLOY_ENABLED` unset/false. When `deploy-production.yml` builds & scans images, copy the 1-line command from GitHub Job Summary and run it cleanly over your home-IP SSH! |

### GitHub Repository Configuration
1. **Environments -> `production`**: Enable **Required reviewers** (restrict to `main` & release tags `v*.*.*`).
2. **Environment/Repo Secrets** (ONLY if Mode A / Mode C automated SSH is enabled):
   - `PROD_EC2_HOST` (Tailscale IP or restricted IP)
   - `PROD_EC2_KNOWN_HOSTS` (verbatim output of `ssh-keyscan` — never skip host verification!)
   - `PROD_DEPLOY_SSH_KEY` (contents of `orbix_deploy_ed25519` private key — **NEVER** your owner `.pem`!)
   - `TAILSCALE_OAUTH_CLIENT_ID` & `TAILSCALE_OAUTH_SECRET` *(if Mode A)*
3. **Repo Variable**: `PROD_SSH_DEPLOY_ENABLED=true` *(set only once SSH connectivity is ready; leave `false` for manual-operator deploy after GHCR build)*.

---

## Step 5 — First Production Release & Verification

1. Push to `main` (runs `ci.yml`) and trigger **`Build, Scan and Publish GHCR Images`** (`target_env=production`) -> note `short_sha`, `backend_ref`, `web_ref`.
2. Ensure DNS `A` records (`theorbix.world`, `www.theorbix.world`, `admin.theorbix.world`) point to EC2 IP (or skip `--issue-cert` if restoring preserved `/etc/letsencrypt`!).
3. On EC2 via owner SSH:
   ```bash
   sudo /opt/orbix/runtime/infrastructure/scripts/install-production.sh \
     --release-sha <SHORT_SHA> \
     --backend-ref sha-<SHORT_SHA>@sha256:<BACKEND_DIGEST> \
     --web-ref sha-<SHORT_SHA>@sha256:<WEB_DIGEST> \
     --issue-cert \
     --certbot-email ops@theorbix.world
   ```
4. Provision initial Admin account (if DB fresh):
   ```bash
   docker exec -it orbix-prod-backend npm run admin:create
   ```

---

## Step 6 — Day-2 Commands & Failure-Testing Matrix

```bash
# Diagnostic status report (containers, memory, Nginx, TLS cert expiry, release SHAs)
sudo /opt/orbix/runtime/infrastructure/scripts/status.sh production

# Run end-to-end health + HTTPS routing + /internal/metrics auth check
sudo /opt/orbix/runtime/infrastructure/scripts/healthcheck.sh --env production

# Instant manual rollback to previous immutable GHCR digest
sudo /opt/orbix/runtime/infrastructure/scripts/rollback.sh --env production --reason "manual-ops-revert"

# Backup local durable assets (Redis durable snapshot, /etc/letsencrypt, release manifests) -> /var/lib/orbix/backups/
sudo /opt/orbix/runtime/infrastructure/scripts/backup.sh --env production

# Safe Docker disk cleanup (preserves running + current + previous release images)
sudo /opt/orbix/runtime/infrastructure/scripts/cleanup.sh --env production
```

| Failure Scenario | Built-In Defense | Recovery Verification |
| :--- | :--- | :--- |
| **SSH Host Key Mismatch / MITM** | Workflows enforce `StrictHostKeyChecking=yes` + `ssh-keygen -F` check; never bypasses verification. | Verify `/etc/ssh/ssh_host_ed25519_key.pub` vs GitHub Secret `PROD_EC2_KNOWN_HOSTS`. |
| **Broken Nginx Config Pushed** | Caught in PR CI `nginx -t` AND checked via `nginx -t` inside `deploy.sh` BEFORE `systemctl reload nginx`, auto-restoring `/etc/nginx` backup on error! | `sudo nginx -t` & inspect `/var/log/orbix/deploy.log`. |
| **Post-Deploy Healthcheck Failure** | `deploy.sh` catches `healthcheck.sh` failure -> **auto-runs `rollback.sh`** reverting `backend` & `web` containers cleanly. | Inspect `/var/log/orbix/deploy.log` and `docker logs orbix-prod-backend --tail 50`. |
| **Migration Failure Mid-Deploy** | `--profile migrate` rolls back TX & exits 1; `deploy.sh` aborts BEFORE touching live `backend`/`web` containers. | Fix SQL idempotently; verify `status.sh`. |
| **GHCR Auth Token Expired (90d)** | `ghcr-login.sh` fails loudly before stopping containers; live containers stay running with zero outage. | Rotate `/etc/orbix/ghcr.token` cleanly & re-run `ghcr-login.sh`. |
| **Disk Exhaustion (<3 GB free)** | `deploy.sh` runs `cleanup.sh` automatically or aborts cleanly before filling `/` 23 GB disk. | `df -h /` + `cleanup.sh --env production`. |
| **ClamAV Memory Spike / OOM** | `ConcurrentDatabaseReload no` + `1664M` cap + `2 GiB` swap; `OrbixContainerOOMKilled` alert fires if killed. | Offload via `compose.scanner-external.yaml`. |
| **Staging Pointing to Production** | `deploy.sh --env staging` aborts immediately on `bhixamqnpcbstfwvmmog`, `rzp_live_`, or `theorbix.world`. | Fix `/etc/orbix/staging.env`. |

### Database TLS prerequisite for hardened releases

Before the first install, manual deployment or rollback to a TLS-hardened
release, provision the official Supabase CA at `/etc/orbix/supabase-ca.crt`.
It is a public CA file, not a database credential:

```bash
sudo chown root:root /etc/orbix/supabase-ca.crt
sudo chmod 0644 /etc/orbix/supabase-ca.crt
openssl x509 -in /etc/orbix/supabase-ca.crt -noout -checkend 0
```

Set the TLS values documented in ENVIRONMENT_VARIABLES.md. A hardened
deployment first validates the host file, then starts disposable candidate-image
probes as the container's configured non-root user. Each probe uses its own
Compose database configuration and executes only `SELECT 1` after a verified
TLS handshake. A failed probe aborts before migrations or replacement of the
running application containers. Healthchecking repeats verified connections
for API and SSR. The migration runner receives the same CA mount.

Rollback retains immutable release references and never downgrades the schema.
An older image which does not implement verified CA-based TLS cannot pass the
candidate probe; deliberately rolling back to an insecure pre-hardening image
is not supported by this guard. Retain at least one prior TLS-hardened image
for subsequent safe rollback. For CA rotation, replace the host CA with the
new trusted bundle, then recreate the API and Web containers through the usual
release workflow (bind-mounted files and in-memory TLS contexts require a fresh
container). Preserve overlapping trusted certificates during rotation when
appropriate. No Redis or ClamAV configuration changes are required.
