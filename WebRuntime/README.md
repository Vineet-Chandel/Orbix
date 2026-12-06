# Isolated Web SSR dependencies

The web image contains two deterministic production-only npm installations:
- `frontend`: external imports from every emitted Vite SSR chunk, including lazy chunks.
- `backend`: the Express SEO server source closure, plus the TSX runtime loader.

Keep these separate because the bundler and Node resolve imports relative to the
existing Frontend and Backend paths. React has a single copy within the frontend
tree. API-only modules must not be installed in the web image.

After changes to either application lockfile or the SSR import graph, build the
Frontend and run `node Frontend/scripts/check-ssr-runtime-deps.mjs` from the repo
root. It checks literal dynamic imports, static imports, package roots and direct
versions against the application locks. Update the respective runtime manifest
with exact resolved versions, using the application lockfile as the starting
inventory; set the root lock entry to the runtime manifest name/version/dependencies
and remove its devDependencies. Run `npm install --package-lock-only --ignore-scripts`
from the runtime manifest directory to resolve/prune the lock, then
`npm ci --omit=dev` to verify it. Commit manifest and lock together. Never copy
or edit individual installed module directories.

The CI image smoke test executes the existing SSR suite with only these
dependencies, mounting test inputs but not application node_modules.
