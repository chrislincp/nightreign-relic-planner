#!/usr/bin/env bash
set -euo pipefail

: "${GITHUB_SHA:?}" "${GITHUB_RUN_NUMBER:?}" "${GITHUB_RUN_ATTEMPT:?}"
: "${DEPLOY_HOST:?}" "${DEPLOY_USER:?}" "${DEPLOY_SSH_KEY:?}" "${DEPLOY_KNOWN_HOSTS:?}"
: "${DEPLOY_PATH:?}" "${DEPLOY_PORT:?}" "${SITE_URL:?}" "${RELEASE_KEEP:?}"

[[ $GITHUB_SHA =~ ^[a-f0-9]{40}$ && $GITHUB_RUN_NUMBER =~ ^[1-9][0-9]*$ ]]
[[ $GITHUB_RUN_ATTEMPT =~ ^[1-9][0-9]*$ ]]
[[ $DEPLOY_HOST =~ ^[a-zA-Z0-9][a-zA-Z0-9.:-]*$ ]]
[[ $DEPLOY_USER == deploy-nightreign ]]
[[ $DEPLOY_PORT =~ ^[1-9][0-9]{0,4}$ && $DEPLOY_PORT -le 65535 ]]
[[ $DEPLOY_PATH == /var/www/nightreign-relic-planner ]]
[[ $SITE_URL == https://nightreign.lincp94.com/ ]]
[[ $RELEASE_KEEP == 3 ]]

read -r checksum artifact_name extra < checked-release/release.sha256
[[ $checksum =~ ^[a-f0-9]{64}$ && $artifact_name == release.tar.gz && -z $extra ]]
(
  cd checked-release
  sha256sum --check --strict release.sha256
)

bash deploy/release.sh verify-bundle checked-release/release.tar.gz "$GITHUB_SHA" --require-wasm

main_head=$(git ls-remote --exit-code origin refs/heads/main)
[[ ${main_head%%$'\t'*} == "$GITHUB_SHA" ]] || {
  printf '%s\n' 'main advanced while this release was queued' >&2
  exit 1
}

umask 077
credentials_directory=$(mktemp -d)
remote_directory=''
ssh_base=(
  -F /dev/null
  -o "Port=$DEPLOY_PORT"
  -o "IdentityFile=$credentials_directory/key"
  -o IdentitiesOnly=yes
  -o BatchMode=yes
  -o StrictHostKeyChecking=yes
  -o "UserKnownHostsFile=$credentials_directory/known_hosts"
  -o GlobalKnownHostsFile=/dev/null
  -o ConnectTimeout=15
  -o ServerAliveInterval=15
  -o ServerAliveCountMax=3
)
cleanup() {
  if [[ -n $remote_directory ]]; then
    ssh "${ssh_base[@]}" -l "$DEPLOY_USER" "$DEPLOY_HOST" \
      "rm -rf -- $remote_directory" || printf '%s\n' 'Could not remove remote staging directory' >&2
  fi
  rm -rf -- "$credentials_directory"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

printf '%s\n' "$DEPLOY_SSH_KEY" > "$credentials_directory/key"
printf '%s\n' "$DEPLOY_KNOWN_HOSTS" > "$credentials_directory/known_hosts"
unset DEPLOY_SSH_KEY DEPLOY_KNOWN_HOSTS
upload_path=$(ssh "${ssh_base[@]}" -l "$DEPLOY_USER" "$DEPLOY_HOST" \
  "umask 077 && mktemp -d $DEPLOY_PATH/.incoming.XXXXXXXX")
[[ $upload_path =~ ^/var/www/nightreign-relic-planner/\.incoming\.[a-zA-Z0-9]{8}$ ]]
remote_directory=$upload_path

sftp_host=$DEPLOY_HOST
if [[ $sftp_host == *:* ]]; then
  sftp_host="[$sftp_host]"
fi
sftp "${ssh_base[@]}" -b - "$DEPLOY_USER@$sftp_host" <<SFTP
cd $remote_directory
put checked-release/release.tar.gz
put checked-release/release.sha256
put deploy/release.sh
put deploy/release.py
SFTP

python3 deploy/public-smoke.py "$GITHUB_SHA" "$SITE_URL" \
  ssh "${ssh_base[@]}" -l "$DEPLOY_USER" "$DEPLOY_HOST" \
  "cd $remote_directory && sha256sum --check --strict release.sha256 && \
   bash release.sh deploy $DEPLOY_PATH $GITHUB_SHA $SITE_URL release.tar.gz $GITHUB_RUN_NUMBER $GITHUB_RUN_ATTEMPT --await-browser"
