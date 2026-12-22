#!/bin/sh
# Install only the reviewed archives beside this script, under the current user.
set -eu
# say ITALIAN ENGLISH: in the language of this computer.
case "${DESIGN_HARNESS_LANG:-${LC_ALL:-${LC_MESSAGES:-${LANG:-}}}}" in it*) say() { printf '%s\n' "$1"; } ;; *) say() { printf '%s\n' "$2"; } ;; esac
if [ "${1:-}" = "--help" ]; then
  say 'Uso: sh INSTALLA-LINUX.sh [--prefix /cartella/nuova]' 'Usage: sh INSTALLA-LINUX.sh [--prefix /new/folder]'
  say 'Nessun download, sudo o accesso a servizi.' 'No downloads, sudo or access to services.'
  exit 0
fi
case "$#" in
  0) : "${HOME:?Home folder not available}"; prefix="$HOME/Applications/Design Harness" ;;
  2) [ "$1" = "--prefix" ] || { say 'Usa --help.' 'Use --help.' >&2; exit 2; }; prefix=$2 ;;
  *) say 'Usa --help.' 'Use --help.' >&2; exit 2 ;;
esac
case "$prefix" in /*) ;; *) say 'Usa un percorso assoluto.' 'Use an absolute path.' >&2; exit 2;; esac
[ "$(uname -s)" = Linux ] && [ "$(uname -m)" = x86_64 ] || { say 'Questo kit è per Linux x86-64.' 'This kit is for Linux x86-64.' >&2; exit 2; }
command -v node >/dev/null 2>&1 && command -v npm >/dev/null 2>&1 || { say 'Installa prima Node.js 26 LTS e npm; il kit non scarica programmi.' 'First install Node.js 26 LTS and npm; the kit does not download programs.' >&2; exit 2; }
if [ -e "$prefix" ] || [ -L "$prefix" ]; then
  say 'Quella cartella esiste già. Non è stato sovrascritto nulla.' 'That folder already exists. Nothing was overwritten.' >&2
  say 'Per controllare o aggiornare una copia precedente, vedi LEGGIMI.md.' 'To check or update an earlier copy, see README.md.' >&2; exit 2
fi
base=$(CDPATH='' cd -P -- "$(dirname -- "$0")" && pwd)
say "Installazione offline in: $prefix" "Offline installation in: $prefix"
node "$base/local-install.mjs" install --prefix "$prefix"
say "Per aprire l’app: $prefix/Design Harness.desktop" "To open the app: $prefix/Design Harness.desktop"
