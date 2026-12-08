#!/usr/bin/env bash
# Non-publishing Linux/AMD64 benchmark. No production credentials or hosts.
set -euo pipefail
root="$(cd "$(dirname "$0")/../.." && pwd)"
baseline=${1:?usage: measure-release-images.sh BASELINE_COMMIT OUTPUT_DIR [CANDIDATE_COMMIT]}
output=${2:?output directory required}
candidate=${3:-HEAD}
mkdir -p "$output"
output="$(cd "$output" && pwd)"
scratch="$(mktemp -d)"
builder=''
cleanup() {
    if [[ -n "$builder" ]]; then docker buildx rm "$builder" >/dev/null 2>&1 || true; fi
    rm -rf "$scratch"
}
trap cleanup EXIT
baseline=$(git -C "$root" rev-parse --verify "$baseline^{commit}")
candidate=$(git -C "$root" rev-parse --verify "$candidate^{commit}")
printf 'baseline=%s\ncandidate=%s\n' "$baseline" "$candidate" | tee "$output/revisions.txt"
mkdir -p "$scratch/baseline" "$scratch/candidate"
git -C "$root" archive "$baseline" | tar -x -C "$scratch/baseline"
git -C "$root" archive "$candidate" | tar -x -C "$scratch/candidate"
printf 'revision\tcomponent\timage_bytes\tgzip_archive_bytes\tbuild_ms\n' >"$output/sizes.tsv"
smoke_failed=0
for revision in baseline candidate; do
    context="$scratch/$revision"
    for component in backend web; do
        dockerfile=Backend/Dockerfile
        args=()
        if [[ "$component" == web ]]; then
            dockerfile=Frontend/Dockerfile
            # The archived pre-cleanup image validator required dummy PUBLIC
            # build inputs. Never pass these to the candidate image.
            if [[ "$revision" == baseline ]] && grep -q 'ORBIX_PUBLIC_FIREBASE_WEB_CONFIG' "$context/$dockerfile"; then
                args+=(--build-arg "ORBIX_PUBLIC_FIREBASE_WEB_CONFIG=AIza$(printf '%035d' 0)"
                    --build-arg ORBIX_PUBLIC_FIREBASE_LOGIN_HOST=orbix-demo.firebaseapp.com
                    --build-arg VITE_FIREBASE_PROJECT_ID=orbix-demo
                    --build-arg VITE_FIREBASE_STORAGE_BUCKET=orbix-demo.firebasestorage.app
                    --build-arg VITE_FIREBASE_MESSAGING_SENDER_ID=123456
                    --build-arg VITE_FIREBASE_APP_ID=1:123456:web:abcdef
                    --build-arg VITE_FIREBASE_MEASUREMENT_ID=G-DUMMY)
            fi
        fi
        image="orbix-${component}:benchmark-${revision}"
        prefix="$output/${revision}-${component}"
        builder="orbix-bench-$$-${revision}-${component}"
        docker buildx create --name "$builder" --driver docker-container >/dev/null
        docker buildx inspect --builder "$builder" --bootstrap >/dev/null
        start="$(date +%s%N)"
        docker buildx build --builder "$builder" --platform linux/amd64 --no-cache --progress=plain --load \
            -f "$context/$dockerfile" -t "$image" "${args[@]}" "$context" 2>&1 | tee "$prefix-build.log"
        duration="$(( ($(date +%s%N)-start)/1000000 ))"
        docker buildx rm "$builder" >/dev/null
        builder=''
        size="$(docker image inspect --format '{{.Size}}' "$image")"
        compressed="$(docker image save "$image" | gzip -n | wc -c | tr -d ' ')"
        printf '%s\t%s\t%s\t%s\t%s\n' "$revision" "$component" "$size" "$compressed" "$duration" | tee -a "$output/sizes.tsv"
        docker history --no-trunc "$image" >"$prefix-layers.txt"
        docker run --rm --network none --entrypoint sh "$image" -c '
            for dir in /app/Backend/node_modules /app/Frontend/node_modules /app/Backend/src /app/Frontend/dist /app/Frontend/dist-server /app/shared; do
                if [ -d "$dir" ]; then du -sk "$dir"; fi
            done
            dpkg-query -W -f="\${Package}\t\${Installed-Size}\n"
        ' >"$prefix-runtime.txt"
        # This output includes all direct and transitive npm package versions.
        docker run --rm --network none --entrypoint sh "$image" -c '
            for dir in /app/Backend /app/Frontend; do
                if [ -f "$dir/package.json" ]; then npm ls --prefix "$dir" --all --omit=dev --json; fi
            done
        ' >"$prefix-npm.json"
        grep 'transferring context:' "$prefix-build.log" >"$prefix-context.txt"
        # Preserve subsequent image measurements after a smoke failure, but fail
        # the overall benchmark after all checks have been attempted.
        if ! bash "$root/infrastructure/tests/test-${component}-runtime-image.sh" "$image" "$context" 2>&1 | tee "$prefix-startup.log"; then
            smoke_failed=1
            printf '%s %s smoke test failed\n' "$revision" "$component" | tee -a "$output/failures.txt" >&2
        fi
    done
done
cat "$output/sizes.tsv"
# Compare observed values only. Missing health/memory measurements stay blank.
python3 - "$output" <<'PY' | tee "$output/comparison.tsv"
import csv, pathlib, re, sys
output = pathlib.Path(sys.argv[1])
rows = {(r['revision'], r['component']): r for r in csv.DictReader((output / 'sizes.tsv').open(), delimiter='\t')}
def startup(revision, component):
    path = output / f'{revision}-{component}-startup.log'
    text = path.read_text(errors='replace') if path.exists() else ''
    ready = re.search(r'health-ready duration \(ms\): (\d+)', text)
    memory = re.search(r'memory at [^:\n]+: ([\d.]+)\s*(B|KiB|MiB|GiB|kB|MB|GB)\s*/', text)
    units = {'B':1, 'KiB':1024, 'MiB':1024**2, 'GiB':1024**3, 'kB':1000, 'MB':1000**2, 'GB':1000**3}
    return {'startup_ms': int(ready[1]) if ready else None,
            'memory_bytes': round(float(memory[1])*units[memory[2]]) if memory else None}
print('component\tmetric\tbaseline\tcandidate\treduction_percent')
for component in ('backend', 'web'):
    values = []
    for revision in ('baseline', 'candidate'):
        row = rows.get((revision, component), {})
        values.append({**{k: int(row[k]) if row.get(k) else None for k in ('image_bytes','gzip_archive_bytes','build_ms')}, **startup(revision, component)})
    for metric in values[0]:
        before, after = (v[metric] for v in values)
        delta = f'{(before-after)/before*100:.2f}' if before and after is not None else ''
        print(component, metric, '' if before is None else before, '' if after is None else after, delta, sep='\t')
PY
exit "$smoke_failed"
