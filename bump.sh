#!/usr/bin/env bash
set -euo pipefail

if [[ $# -ne 1 ]]; then
  echo "Usage: $0 <version>   (e.g. $0 1.0.2)" >&2
  exit 1
fi

RAW_VERSION="$1"
VERSION="${RAW_VERSION#v}"

if [[ ! "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+([-.][0-9A-Za-z.]+)?$ ]]; then
  echo "Error: invalid version '$RAW_VERSION'. Expected semantic version like 1.0.2" >&2
  exit 1
fi

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

python3 - "$VERSION" <<'PY'
import pathlib
import re
import sys

version = sys.argv[1]

def replace_first_version_tag(path_str: str) -> None:
    p = pathlib.Path(path_str)
    text = p.read_text(encoding="utf-8")
    updated, count = re.subn(
        r"(<version>)[^<]+(</version>)",
        rf"\g<1>{version}\g<2>",
        text,
        count=1,
    )
    if count != 1:
        raise RuntimeError(f"Could not update <version> in {path_str}")
    p.write_text(updated, encoding="utf-8")

for pom in [
    "pom.xml",
    "gitworld-backend/pom.xml",
    "gitworld-frontend/pom.xml",
    "gitworld-desktop/pom.xml",
]:
    replace_first_version_tag(pom)

readme = pathlib.Path("README.md")
if readme.exists():
    txt = readme.read_text(encoding="utf-8")
    txt = re.sub(r"gitworld-backend-[0-9]+\.[0-9]+\.[0-9]+(?:[-.][0-9A-Za-z.]+)?\.jar", f"gitworld-backend-{version}.jar", txt)
    txt = re.sub(r"GitWorld-[0-9]+\.[0-9]+\.[0-9]+(?:[-.][0-9A-Za-z.]+)?\.AppImage", f"GitWorld-{version}.AppImage", txt)
    readme.write_text(txt, encoding="utf-8")
PY

npm --prefix gitworld-frontend version "$VERSION" --no-git-tag-version --allow-same-version >/dev/null
npm --prefix gitworld-desktop version "$VERSION" --no-git-tag-version --allow-same-version >/dev/null

echo "Bumped GitWorld version to $VERSION in:"
echo "  - pom.xml"
echo "  - gitworld-backend/pom.xml"
echo "  - gitworld-frontend/pom.xml"
echo "  - gitworld-desktop/pom.xml"
echo "  - gitworld-frontend/package.json (+ package-lock.json)"
echo "  - gitworld-desktop/package.json (+ package-lock.json)"
echo "  - README.md"
