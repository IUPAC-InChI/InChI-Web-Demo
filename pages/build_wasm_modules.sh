#!/bin/bash

# Run commands in subshells (i.e., ()) to avoid unintended interactions.

set -e
set -u


root_dir=$1  # Absolute path to the root directory of the project
readonly root_dir

inchi_versions_file="${root_dir}/pages/inchi_versions.json"
readonly inchi_versions_file

source "${root_dir}/pages/utils.sh"

# Build InChI
versions=$(jq -r 'keys_unsorted[]' "$inchi_versions_file")
while IFS= read -r version; do
    [ -n "$version" ] || continue
    if [ "$version" = "1.06" ]; then
        build_inchi_wasm "$version" "$inchi_versions_file" "$root_dir" "${root_dir}/inchi/util.c.patch"
    else
        build_inchi_wasm "$version" "$inchi_versions_file" "$root_dir"
    fi
done <<< "$versions"

# Build RInChI
build_rinchi_wasm "$root_dir"
