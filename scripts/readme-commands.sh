#!/usr/bin/env bash
# Prints the first code block of one language in README.md, so the test runs
# exactly what a reader copies.  Usage: readme-commands.sh sh|powershell [n]
set -euo pipefail
awk -v lang="$1" -v want="${2:-1}" '
	{ sub(/\r$/, "") }
	in_block && /^```/ { exit }
	in_block { print }
	$0 == "```" lang && ++n == want { in_block = 1 }
' "$(dirname "$0")/../README.md" | grep .
