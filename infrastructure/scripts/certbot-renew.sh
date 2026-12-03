#!/usr/bin/env bash
# Manual or Cron Wrapper for Host Certbot Renewal + Safe Host Nginx Reload

set -euo pipefail

certbot renew --webroot -w /var/www/certbot --deploy-hook "nginx -t && systemctl reload nginx"
