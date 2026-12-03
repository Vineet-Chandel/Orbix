# Orbix Production Infrastructure — Beginner-Friendly Hinglish Guide

> **Ye guide kis cheez ke liye hai?**
> Isme humne AWS ECR/IAM/SSM jaisi saari complex cheezein hata kar **single-developer friendly, super clean aur rock-solid Linux + Docker + GHCR + SSH setup** banaya hai. Har step simple Hinglish mein samjhaya gaya hai taaki aap confidently production deploy aur manage kar sako!

---

## 1. Basic Samajh: Dockerfile vs Image vs Container

1. **Dockerfile (`Backend/Dockerfile`, `Frontend/Dockerfile`) — Recipe Book**:
   - Ye sirf instructions ki file hai: Node `22.23.5` lo, Poppler/LibreOffice install karo (`Backend`), React client + SSR build karo (`Frontend`), dev tools htao (`npm ci --omit=dev`), non-root `orbix` user banao.
2. **Docker Image — Sealed Tiffin Box (Immutable Snapshot)**:
   - GitHub Actions jab code build karta hai to ek **GHCR** (`ghcr.io/vineet-chandel/orbix-backend:sha-...`) image banti hai.
   - **Rule**: Image ke andar kabhi `.env` secrets, API keys ya DB passwords nahi jaate! Aur production mein kabhi sirf `latest` tag se deploy nahi karte — hamesha commit `sha-...` + `@sha256:...` digest use hota hai taaki har deploy exact same verified build chalaye.
3. **Docker Container — Garam Karke Serve Karna**:
   - EC2 machine par Docker Compose us image ko uthata hai aur EC2 ke `/etc/orbix/production.env` (`0600 root:root` secret file) ko container ke memory mein feed karke app chalata hai.
   - Containers **`read_only: true`** pe chalte hain (apni disk modify nahi kar sakte!) aur **`127.0.0.1`** par bind hote hain — bahar se seedha port `3000` ya `4173` par koi attack nahi kar sakta!

---

## 2. Host Nginx + Certbot + Docker Compose (Zero Conflict Design)

Aapke reset EC2 server par **Ubuntu 26.04.1 LTS**, **Docker Engine**, **Docker Compose**, **Nginx**, aur **Certbot** pehle se installed hain (`3.7 GiB` RAM, `2 GiB` swap, `23 GB` disk, aur `/opt/orbix`, `/etc/orbix`, `/var/lib/orbix`, `/var/log/orbix` folders ready hain).

Iska sabse smart layout ye hai:
- **Host Ubuntu Nginx** ports `80` aur `443` par internet traffic leta hai aur Host **Certbot** (`/etc/letsencrypt`) se SSL handle hota hai.
- **Nginx ki config bhi GitHub repo (`infrastructure/nginx/`) mein versioned hai!** Jab bhi naya deploy hota hai, `deploy.sh` latest Nginx config ko `/etc/nginx/` mein copy karke pehle **`nginx -t`** test karta hai; agar valid ho tabhi bina downtime `systemctl reload nginx` karta hai!
- **Docker Containers** sirf andar chalti hain:
  1. `orbix-prod-web` (`127.0.0.1:4173`): Public pages SSR + Vite bundle + Admin Console UI (`/admin*`) + `/api/seo/page`.
  2. `orbix-prod-backend` (`127.0.0.1:3000`): API + `/api/admin/*` + 7 background workers + PDF/Word preview converters + `--profile migrate` runner.
  3. `orbix-prod-redis-cache` (`allkeys-lru`, temporary cache).
  4. `orbix-prod-redis-durable` (`noeviction + appendonly yes`, BullMQ queues & admin brute-force protection).
  5. `orbix-prod-clamav`: Antivirus scanner for Educator notes (`ConcurrentDatabaseReload no` taaki 3.7 GiB RAM crash na ho!).
  6. `orbix-prod-alloy` (optional monitoring): Grafana Cloud par metrics bhejta hai bina `/var/run/docker.sock` mount kiye!

---

## 3. Fake `Admin/` Folder Kyun Nahi aur `admin.theorbix.world` Security Kaise Kaam Karti Hai?

- Codebase mein Admin Console already `Frontend/src/admin/` aur `Backend/src/Routes/admin/` mein bana hua hai — alag repo nahi hai.
- Admin login strictly `__Host-orbix_admin_session` cookie use karta hai (`Secure`, `HttpOnly`, `SameSite=Strict`, `Path=/`, no `Domain`).
- Isliye Host Nginx **`admin.theorbix.world`** par `/admin*` (`web:4173`) aur `/api/admin/*` (`backend:3000`) **same domain** se chalata hai, aur **`theorbix.world`** par `/admin` maangne par seedha **`404`** deta hai!
- `compose.production.yaml` mein `ADMIN_TRUSTED_PROXIES="127.0.0.1,::1,172.28.0.1"` set hai taaki Backend sirf Host Nginx ke `X-Forwarded-For` real client IP pe bharosa kare, attacker ke fake headers pe nahi!

---

## 4. GHCR & Zero-AWS Security: Read-Only Token + Restricted `orbix-deploy` SSH

Humne AWS ECR/IAM/SSM bilkul hata diya. Replace kaise hua?
1. **GitHub Packages (`ghcr.io`)**:
   - CI pipeline GitHub ke built-in `GITHUB_TOKEN` (`packages: write`) se images `ghcr.io/vineet-chandel/orbix-backend` & `orbix-web` mein push karta hai aur **Trivy** se scan karta hai.
   - EC2 server par `/etc/orbix/ghcr.token` mein sirf ek **read-only (`read:packages`)** GitHub PAT rehta hai (`chmod 0600 root:root`).
2. **Alag Restricted SSH Key (`orbix-deploy`) — Owner `.pem` GitHub mein KABHI NAHI!**
   - `bootstrap.sh` ek special user `orbix-deploy` banata hai jiske `~/.ssh/authorized_keys` par **`command="/usr/local/bin/orbix-ssh-dispatch"`** lock laga hai.
   - Iska matlab GitHub deploy key se koi terminal shell nahi khol sakta, `/etc/orbix/production.env` nahi padh sakta — sirf `deploy-bundle`, `rollback`, `healthcheck`, ya `status` trigger kar sakta hai!
   - **Host Key Verification**: Workflow hamesha `StrictHostKeyChecking=yes` + `EC2_SSH_KNOWN_HOSTS` check karta hai!
   - **GitHub Runner IP Problem**: Kyunki GitHub runners ka IP badalta rehta hai, Port `22` sabke liye (`0.0.0.0/0`) kholna risky hai.
     - Ya to **Tailscale** lagayein (zero port 22 exposed!),
     - Ya default safe mode mein Port `22` sirf **aapke ghar/office ke IP** pe rakhein — CI images build/push karke ready rakhega aur Summary mein ek exact copy-paste SSH command dega!

---

## 5. Har Release Mein Kya Hota Hai? (`Git Push -> Safe Production`)

1. `git push` -> `CI Verification` checks secrets, scripts, Compose, Host Nginx `nginx -t`, TypeScript, Frontend build & all Backend test suites.
2. Release (`Deploy Production` + manual approval `DEPLOY-PRODUCTION`) -> `ghcr.io` pe immutable `sha-...` images push + Trivy scan.
3. EC2 par `deploy.sh`:
   - `flock` lock lagata hai.
   - Check karta hai 3 GB disk free hai aur `/etc/orbix/production.env` ke zaroori keys present hain.
   - Pehle images pull karta hai, `previous.env` save karta hai, `migrate` (`--confirm` + DB lock) chalata hai.
   - Phir `backend` & `web` update karta hai -> Host Nginx config copy karke `nginx -t && systemctl reload nginx` chalata hai.
   - `healthcheck.sh` public site + `/robots.txt` + `/sitemap.xml` + `admin.theorbix.world` + `/internal/metrics` test karta hai.
   - **Agar kuch bhi fail ho -> automatic `rollback.sh` purane working containers ko wapas zinda kar deta hai!**
