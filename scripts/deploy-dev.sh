#!/usr/bin/env bash
set -euo pipefail

revision=${1:-}
repository=${2:-}
if [[ ! $revision =~ ^[0-9a-f]{40}$ || ! $repository =~ ^[a-zA-Z0-9_.-]+/[a-zA-Z0-9_.-]+$ ]]; then
  echo 'Usage: bash scripts/deploy-dev.sh <commit-sha> <owner/repository>' >&2
  exit 2
fi

app_dir=${TOURISM_APP_DIR:-/opt/tourism-app}
deploy_dir="$app_dir/.deploy-dev"
source_dir="$deploy_dir/source"
for env_file in "$app_dir/.env" "$app_dir/be/.env"; do
  if [[ ! -r $env_file ]]; then
    printf 'Cannot read %s\n' "$env_file" >&2
    exit 1
  fi
done

mkdir -p "$source_dir"
exec 9>"$deploy_dir/deploy.lock"
flock 9

git -C "$source_dir" init --quiet
git -C "$source_dir" fetch --quiet --depth=1 --no-tags "https://github.com/$repository.git" refs/heads/dev
dev_head=$(git -C "$source_dir" rev-parse FETCH_HEAD)
if [[ $dev_head != "$revision" ]]; then
  printf 'Skipping %s. The dev branch is now at %s.\n' "$revision" "$dev_head"
  exit 0
fi

git -C "$source_dir" checkout --quiet --detach "$revision"
ln -sfnT "$app_dir/be/.env" "$source_dir/be/.env"

# Use the same Compose project and volumes as the existing demo stack.
compose=(docker compose --project-name datn-n7 --project-directory "$source_dir"
  --env-file "$app_dir/.env" -f "$source_dir/compose.yml" -f "$source_dir/compose.web.remote-ai.yml")
"${compose[@]}" config --quiet
"${compose[@]}" build backend frontend
"${compose[@]}" up -d --no-build --no-deps --wait --wait-timeout 180 backend
# Restart Nginx so it resolves the current backend container address.
"${compose[@]}" up -d --no-build --no-deps --force-recreate --wait --wait-timeout 60 frontend

frontend_address=$("${compose[@]}" port frontend 80)
curl_args=(--fail --silent --show-error --retry 5 --retry-connrefused --retry-delay 2 --max-time 10 --output /dev/null)
curl "${curl_args[@]}" "http://$frontend_address/health"
curl "${curl_args[@]}" "http://$frontend_address/api/v1/places?page=1&limit=1"
printf 'Demo web deployed at %s.\n' "$revision"
