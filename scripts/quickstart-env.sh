#!/bin/sh
# Creates .env for docker-compose.quickstart.yml from .env.example with fresh random secrets.
# An existing .env is never changed.
# Usage: sh scripts/quickstart-env.sh [target-directory]   (default: repository root)
set -eu
umask 077

root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
dir=${1:-$root}
template=$root/.env.example
target=$dir/.env
tmp=$dir/.env.tmp.$$

fail() {
    echo "Error: $*" >&2
    exit 1
}

refuse_existing() {
    if [ -e "$target" ] || [ -L "$target" ]; then
        fail "$target already exists and was left unchanged."
    fi
}

# random_hex BYTES: prints 2 * BYTES hex characters.
random_hex() {
    if command -v openssl >/dev/null 2>&1; then
        value=$(openssl rand -hex "$1" | tr -d '\r\n')
    else
        value=$(od -An -v -N "$1" -t x1 /dev/urandom | tr -d ' \r\n')
    fi
    [ "${#value}" -eq $(($1 * 2)) ] || fail "could not generate a random value."
    printf '%s' "$value"
}

[ -f "$template" ] || fail "$template not found."
[ -d "$dir" ] || fail "$dir is not a directory."
refuse_existing

master_key=$(random_hex 32)
jwt_secret=$(random_hex 32)
admin_password=$(random_hex 16)
db_password=$(random_hex 24)

# The file is created empty and owner-only before any secret is written to it.
trap 'rm -f "$tmp"' EXIT
trap 'exit 1' HUP INT TERM
(set -C; : > "$tmp")
chmod 600 "$tmp"

written=0
while IFS= read -r line || [ -n "$line" ]; do
    case $line in
        CONTROLA_SECURITY_MASTER_KEY=*) line=CONTROLA_SECURITY_MASTER_KEY=$master_key ;;
        JWT_SECRET=*) line=JWT_SECRET=$jwt_secret ;;
        CONTROLA_ADMIN_PASSWORD=*) line=CONTROLA_ADMIN_PASSWORD=$admin_password ;;
        POSTGRES_PASSWORD=*) line=POSTGRES_PASSWORD=$db_password ;;
        SPRING_DATASOURCE_PASSWORD=*) line=SPRING_DATASOURCE_PASSWORD=$db_password ;;
        *) printf '%s\n' "$line" >> "$tmp"; continue ;;
    esac
    printf '%s\n' "$line" >> "$tmp"
    written=$((written + 1))
done < "$template"
[ "$written" -eq 5 ] || fail "$template does not contain each expected setting exactly once."

# A hard link never overwrites; mv is the fallback for file systems without hard links.
if ! ln "$tmp" "$target" 2>/dev/null; then
    refuse_existing
    mv "$tmp" "$target"
fi

cat <<INFO
Created $target

  Address:        http://localhost:3000
  Username:       admin
  Start password: $admin_password

The password is shown only now; it is also stored as CONTROLA_ADMIN_PASSWORD in .env.
INFO
