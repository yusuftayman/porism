#!/bin/sh
# Runs PHPUnit for the checkout in the current directory (the pilot or a slot).
# Local by default; with FORMAL_IMAGE set it runs in a throwaway container of that image with no network and the
# pilot's vendor/ mounted read-only, so ten agents can run specs side by side without touching shared services.
# usage: phpunit.sh <phpunit args>...      FORMAL_TOOL=pint phpunit.sh <pint args>...
set -u
TOOL=${FORMAL_TOOL:-phpunit}
case "$TOOL" in
  pint) set -- ./vendor/bin/pint "$@" ;;
  phpunit) set -- php -d memory_limit=-1 ./vendor/bin/phpunit --no-coverage --do-not-cache-result "$@" ;;
  *) echo "phpunit.sh: FORMAL_TOOL must be phpunit or pint"; exit 2 ;;
esac
if [ -z "${FORMAL_IMAGE:-}" ]; then
  exec "$@"
fi
PILOT=${FORMAL_PILOT:-}
[ -n "$PILOT" ] && [ -d "$PILOT/vendor" ] || { echo "phpunit.sh: set FORMAL_PILOT to a checkout with vendor/ installed"; exit 2; }
exec docker run --rm --network none \
  -v "$(pwd)":/var/app -v "$PILOT/vendor":/var/app/vendor:ro \
  -w /var/app "$FORMAL_IMAGE" "$@"
