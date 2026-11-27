#!/usr/bin/env bash
# Serve the app locally with no-store headers. Usage: ./serve.sh [port]
set -euo pipefail
PORT="${1:-8080}"
cd "$(dirname "$0")"
exec python3 serve.py "$PORT"
