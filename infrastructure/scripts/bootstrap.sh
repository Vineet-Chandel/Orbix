#!/usr/bin/env bash
# Fresh EC2 Hardening & Runtime Bootstrap for Orbix (Ubuntu 26.04.1 LTS / AMD64)
# Idempotent: safe to run on an already-provisioned host containing Docker, Nginx, Certbot,
# 2 GB swap, and /opt/orbix, /etc/orbix, /var/lib/orbix, /var/log/orbix.
#
# Usage:
#   sudo bash /opt/orbix/runtime/infrastructure/scripts/bootstrap.sh [--deploy-pubkey "ssh-ed25519 AAAA..."]

set -euo pipefail

if [ "$(id -u)" -ne 0 ]; then
  echo "ERROR: bootstrap.sh must run as root (use sudo)." >&2
  exit 1
fi

ARCH="$(dpkg --print-architecture)"
if [ "$ARCH" != "amd64" ]; then
  echo "ERROR: Expected amd64 architecture, detected '${ARCH}'." >&2
  exit 1
fi

DEPLOY_PUBKEY=""
while [ "$#" -gt 0 ]; do
  case "$1" in
    --deploy-pubkey) DEPLOY_PUBKEY="${2:?}"; shift 2 ;;
    *) echo "ERROR: Unknown option: $1" >&2; exit 1 ;;
  esac
done

export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y --no-install-recommends \
  ca-certificates \
  curl \
  jq \
  ufw \
  util-linux \
  openssl \
  python3 \
  fail2ban \
  unattended-upgrades \
  logrotate

# 1. Verify Docker Engine, Compose v2, Nginx, and Certbot are installed
for BIN in docker nginx certbot python3; do
  if ! command -v "$BIN" >/dev/null 2>&1; then
    echo "ERROR: Required runtime tool '${BIN}' is not installed on this host." >&2
    exit 1
  fi
done
docker compose version >/dev/null

# 2. Verify / ensure 2 GB swap & kernel sysctl protections for 3.7 GiB RAM host
if ! swapon --show | grep -q '/swapfile' && [ -z "$(swapon --show --noheadings)" ]; then
  if [ ! -f /swapfile ]; then
    fallocate -l 2G /swapfile || dd if=/dev/zero of=/swapfile bs=1M count=2048
    chmod 0600 /swapfile
    mkswap /swapfile
  fi
  swapon /swapfile
fi
if [ -f /swapfile ] && ! grep -q '^/swapfile ' /etc/fstab; then
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

cat > /etc/sysctl.d/99-orbix.conf <<'EOF'
vm.swappiness=10
vm.overcommit_memory=1
net.core.somaxconn=1024
EOF
sysctl --system >/dev/null

# 3. Verify standard Orbix directory layout & restrictive permissions
install -d -m 0755 /opt/orbix
install -d -m 0755 /opt/orbix/runtime
install -d -m 0755 /opt/orbix/releases
install -d -m 0700 -o root -g root /etc/orbix
install -d -m 0750 /var/lib/orbix
install -d -m 0750 /var/lib/orbix/backups
install -d -m 0755 /var/lib/orbix/monitoring/textfile
install -d -m 0755 /var/log/orbix
install -d -m 0750 -o www-data -g adm /var/log/orbix/nginx
install -d -m 0755 /var/www/certbot

# 4. Log rotation for /var/log/orbix/*
cat > /etc/logrotate.d/orbix <<'EOF'
/var/log/orbix/nginx/*.log {
    daily
    missingok
    rotate 14
    compress
    delaycompress
    notifempty
    create 0640 www-data adm
    sharedscripts
    postrotate
        [ -f /run/nginx.pid ] && kill -USR1 "$(cat /run/nginx.pid)" 2>/dev/null || true
    endscript
}

/var/log/orbix/*.log {
    weekly
    missingok
    rotate 12
    compress
    delaycompress
    notifempty
    create 0640 root adm
}
EOF

# 5. Install forced-command SSH dispatcher + restricted deployment user (orbix-deploy)
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
install -m 0755 -o root -g root "${SCRIPT_DIR}/orbix-ssh-dispatch.sh" /usr/local/bin/orbix-ssh-dispatch

if ! id orbix-deploy >/dev/null 2>&1; then
  useradd --system --create-home --home-dir /home/orbix-deploy --shell /bin/bash orbix-deploy
fi
install -d -m 0700 -o orbix-deploy -g orbix-deploy /home/orbix-deploy/.ssh
install -d -m 0750 -o orbix-deploy -g root /var/lib/orbix/incoming

if [ -n "$DEPLOY_PUBKEY" ]; then
  if ! echo "$DEPLOY_PUBKEY" | grep -qE '^ssh-(ed25519|rsa|ecdsa-sha2-nistp256) '; then
    echo "ERROR: Invalid SSH public key format." >&2
    exit 1
  fi
  AUTH_KEYS="/home/orbix-deploy/.ssh/authorized_keys"
  cat > "$AUTH_KEYS" <<EOF
restrict,no-pty,no-port-forwarding,no-agent-forwarding,no-X11-forwarding,command="/usr/local/bin/orbix-ssh-dispatch" ${DEPLOY_PUBKEY}
EOF
  chown orbix-deploy:orbix-deploy "$AUTH_KEYS"
  chmod 0600 "$AUTH_KEYS"
  echo "Configured restricted deploy key for user 'orbix-deploy'."
fi

SSH_DROPIN=/etc/ssh/sshd_config.d/99-orbix-deploy.conf
BOOTSTRAP_TMP="$(mktemp -d)"
trap 'rm -rf "$BOOTSTRAP_TMP"' EXIT
if [ -e "$SSH_DROPIN" ]; then
  cp -p "$SSH_DROPIN" "$BOOTSTRAP_TMP/ssh-previous"
fi
cat > "$BOOTSTRAP_TMP/ssh-candidate" <<'EOF'
Match User orbix-deploy
    AuthenticationMethods publickey
    PubkeyAuthentication yes
    PasswordAuthentication no
    KbdInteractiveAuthentication no
    PermitTTY no
    DisableForwarding yes
    PermitTunnel no
    PermitUserRC no
    ForceCommand /usr/local/bin/orbix-ssh-dispatch
Match all
EOF

# sudo-rs accepts explicit command rules and NOPASSWD; no requiretty override is needed.
cat > "$BOOTSTRAP_TMP/sudoers-candidate" <<'EOF'
orbix-deploy ALL=(root) NOPASSWD: /opt/orbix/runtime/infrastructure/scripts/deploy.sh *
orbix-deploy ALL=(root) NOPASSWD: /opt/orbix/runtime/infrastructure/scripts/rollback.sh *
orbix-deploy ALL=(root) NOPASSWD: /opt/orbix/runtime/infrastructure/scripts/healthcheck.sh *
orbix-deploy ALL=(root) NOPASSWD: /opt/orbix/runtime/infrastructure/scripts/status.sh *
EOF
chmod 0440 "$BOOTSTRAP_TMP/sudoers-candidate"
visudo -c -f "$BOOTSTRAP_TMP/sudoers-candidate" >/dev/null

restore_ssh_dropin() {
  if [ -e "$BOOTSTRAP_TMP/ssh-previous" ]; then
    install -m 0644 "$BOOTSTRAP_TMP/ssh-previous" "$SSH_DROPIN"
  else
    rm -f "$SSH_DROPIN"
  fi
}
install -m 0644 -o root -g root "$BOOTSTRAP_TMP/ssh-candidate" "$SSH_DROPIN"
if ! sshd -t ||
   ! sshd -T -C user=orbix-deploy,host=localhost,addr=127.0.0.1 | grep -Fx 'forcecommand /usr/local/bin/orbix-ssh-dispatch' >/dev/null; then
  restore_ssh_dropin
  echo "ERROR: Candidate SSH policy is invalid or not active; restored previous drop-in." >&2
  exit 1
fi
if ! systemctl reload ssh.service && ! systemctl reload sshd.service; then
  restore_ssh_dropin
  echo "ERROR: Could not reload OpenSSH; restored previous drop-in." >&2
  exit 1
fi

install -m 0440 -o root -g root "$BOOTSTRAP_TMP/sudoers-candidate" /etc/sudoers.d/orbix-deploy
visudo -c >/dev/null

# 6. UFW firewall hygiene (preserve any existing SSH allow rule so operator session is never cut off)
ufw default deny incoming
ufw default allow outgoing
ufw allow 80/tcp comment 'Orbix HTTP / ACME HTTP-01'
ufw allow 443/tcp comment 'Orbix HTTPS'
ufw deny 8080/tcp comment 'Deny external Nginx status scraping'
ufw deny 3000/tcp comment 'Deny direct Backend API access'
ufw deny 4173/tcp comment 'Deny direct Web SSR access'
ufw --force enable

# 7. Unattended security upgrades & fail2ban
dpkg-reconfigure -f noninteractive unattended-upgrades || true
systemctl enable --now fail2ban

# 8. Systemd timers: Docker metrics textfile exporter + Let's Encrypt auto-reload hook
cat > /etc/systemd/system/orbix-container-metrics.service <<'EOF'
[Unit]
Description=Export Orbix Docker container status metrics for Grafana Alloy
After=docker.service
Requires=docker.service

[Service]
Type=oneshot
ExecStart=/opt/orbix/runtime/infrastructure/scripts/host-container-metrics.sh
EOF

cat > /etc/systemd/system/orbix-container-metrics.timer <<'EOF'
[Unit]
Description=Run Orbix Docker container metrics export every 30s

[Timer]
OnBootSec=30s
OnUnitActiveSec=30s
AccuracySec=5s

[Install]
WantedBy=timers.target
EOF

# Ensure host Certbot reloads Nginx smoothly after every automated renewal
install -d -m 0755 /etc/letsencrypt/renewal-hooks/deploy
cat > /etc/letsencrypt/renewal-hooks/deploy/reload-nginx.sh <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
nginx -t && systemctl reload nginx
EOF
chmod 0755 /etc/letsencrypt/renewal-hooks/deploy/reload-nginx.sh

systemctl daemon-reload
systemctl enable --now orbix-container-metrics.timer

echo "=== Orbix EC2 Bootstrap & SSH Hardening Complete ==="
docker --version
docker compose version
nginx -v
certbot --version
free -h
swapon --show
ufw status verbose
