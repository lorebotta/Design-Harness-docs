#!/bin/sh
# Install only the reviewed archives beside this script, under the current user.
set -eu
if [ "${1:-}" = "--help" ]; then
  printf '%s\n' 'Uso: sh INSTALLA-LINUX.sh [--prefix /cartella/nuova]' 'Nessun download, sudo o accesso a servizi.'
  exit 0
fi
case "$#" in
  0) : "${HOME:?Cartella personale non disponibile}"; prefix="$HOME/Applications/Design Harness" ;;
  2) [ "$1" = "--prefix" ] || { printf '%s\n' 'Usa --help.' >&2; exit 2; }; prefix=$2 ;;
  *) printf '%s\n' 'Usa --help.' >&2; exit 2 ;;
esac
case "$prefix" in /*) ;; *) printf '%s\n' 'Usa un percorso assoluto.' >&2; exit 2;; esac
[ "$(uname -s)" = Linux ] && [ "$(uname -m)" = x86_64 ] || { printf '%s\n' 'Questo kit è per Linux x86-64.' >&2; exit 2; }
command -v node >/dev/null 2>&1 && command -v npm >/dev/null 2>&1 || { printf '%s\n' 'Installa prima Node.js 26 LTS e npm; il kit non scarica programmi.' >&2; exit 2; }
if [ -e "$prefix" ] || [ -L "$prefix" ]; then
  printf '%s\n' 'Quella cartella esiste già. Non è stato sovrascritto nulla.' 'Per controllare o aggiornare una copia precedente, vedi LEGGIMI.md.' >&2; exit 2
fi
base=$(CDPATH='' cd -P -- "$(dirname -- "$0")" && pwd)
printf '%s\n' "Installazione offline in: $prefix"
node "$base/local-install.mjs" install --prefix "$prefix"
printf '%s\n' "Per aprire l’app: $prefix/Design Harness.desktop"
