#!/usr/bin/env bash
# Non-publishing Linux/AMD64 benchmark. No production credentials or hosts.
set -euo pipefail
root="$(cd "$(dirname "$0")/../.." && pwd)"
baseline=${1:?usage: measure-release-images.sh BASELINE_COMMIT OUTPUT_DIR}
output=${2:?output directory required}
mkdir -p "$output"
output="$(cd "$output" && pwd)"
scratch="$(mktemp -d)"
builder=''
cleanup() {
    if [[ -n "$builder" ]]; then docker buildx rm "$builder" >/dev/null 2>&1 || true; fi
    rm -rf "$scratch"
}
trap cleanup EXIT
git -C "$root" archive "$baseline" | tar -x -C "$scratch"
printf 'revision\tcomponent\timage_bytes\tgzip_archive_bytes\tbuild_ms\n' >"$output/sizes.tsv"
for revision in baseline candidate; do
    context="$root"
    [[ "$revision" != baseline ]] || context="$scratch"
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
        printf '%s\t%s\t%s\t%s\t%s\n' "$revision" "$component" "$size" "$compressed" "$duration" >>"$output/sizes.tsv"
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
        if [[ "$component" == web ]]; then
            bash "$root/infrastructure/tests/test-web-runtime-image.sh" "$image" | tee "$prefix-startup.log"
        else
            bash "$root/infrastructure/tests/test-backend-runtime-image.sh" "$image" | tee "$prefix-startup.log"
        fi
    done
done
cat "$output/sizes.tsv"
