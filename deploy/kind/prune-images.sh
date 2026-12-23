#!/usr/bin/env bash
# Remove old web and Cadence builds from the kind cluster.
#   deploy/kind/prune-images.sh [-n] IMAGE...    keep IMAGE...; -n lists what would go
# `kind load` gives each image a second name, import-<date>@<digest>. Removing only the
# readaloud-* tag leaves that name, and the image, behind, so every name has to go.
# crictl can report an image with several names as deleted without removing it, so ctr
# does the removing. crictl may list such an image until containerd restarts.
# Images a container uses stay, and so does everything that is not one of our builds.
set -euo pipefail
node=readaloud-control-plane
dry_run=no
if [ "${1:-}" = "-n" ]; then dry_run=yes; shift; fi
[ $# -gt 0 ] || { echo "usage: $0 [-n] IMAGE..." >&2; exit 2; }

# Prints every name containerd has for every old image.
old_names() {
  local images containers names
  images=$(docker exec "$node" crictl images -o json)
  containers=$(docker exec "$node" crictl ps -a -o json)
  names=$(docker exec "$node" ctr -n k8s.io images ls -q)
  python3 -c '
import json, sys
images = json.loads(sys.argv[1])["images"]
used = {c.get("imageRef") for c in json.loads(sys.argv[2])["containers"]}
names = sys.argv[3].splitlines()
keep = {"docker.io/library/" + image for image in sys.argv[4:]}
if keep - set(names):
    sys.exit("not in the cluster: " + ", ".join(sorted(keep - set(names))))
builds = ("docker.io/library/readaloud-web:", "docker.io/library/readaloud-cadence:")
for image in images:
    tags, digests = image.get("repoTags") or [], image.get("repoDigests") or []
    if used & {image["id"], *digests} or keep & set(tags) or not (tags or digests):
        continue
    # A build that lost its tag has only import names left.
    if not all(t.startswith(builds) for t in tags) or not all(d.startswith("docker.io/library/import-") for d in digests):
        continue
    ours = {image["id"], *tags}
    imports = {d.split("/")[-1] for d in digests}  # containerd stores these without the registry
    for name in names:
        if name in ours or name in imports:
            print(name)
' "$images" "$containers" "$names" "$@"
}

old=$(old_names "$@")
if [ -z "$old" ]; then echo "No old images"; exit 0; fi
if [ "$dry_run" = yes ]; then echo "$old"; exit 0; fi
# shellcheck disable=SC2086 # one argument per name
docker exec "$node" ctr -n k8s.io images rm --sync $old >/dev/null
left=$(old_names "$@")
if [ -n "$left" ]; then echo "still in the cluster:" >&2; echo "$left" >&2; exit 1; fi
echo "Removed old images ($(wc -l <<<"$old") names)"
