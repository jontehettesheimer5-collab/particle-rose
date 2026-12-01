#!/bin/sh
set -eu
# Mounted Railway volumes replace image directory ownership on first deploy.
mkdir -p "${APP_DATA_DIR:-/data}"
chown 1001:1001 "${APP_DATA_DIR:-/data}"
exec setpriv --reuid=1001 --regid=1001 --init-groups node server.js
