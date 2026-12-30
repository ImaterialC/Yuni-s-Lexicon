"""Package the current standalone reader's display data and refresh its glossary."""
import argparse
import base64
import json
from pathlib import Path
import re

from build_catalog import ROOT, write_local
from display import local_catalog, snapshot


def package(repo):
    html = (ROOT / "index.html").read_text(encoding="utf-8")
    payload = html.split('<script id="data" type="application/json">', 1)[1].split("</script>", 1)[0]
    export = snapshot(json.loads(payload))
    local = local_catalog(export, repo)
    web = ROOT / "web"
    owners = {str(u["id"]): u["glossary"] for u in export["units"] if u["kind"] != "variant"}
    for group, originals in export["icons"].items():
        images = export["icons"][group] = originals.copy()
        for key, value in images.items():
            if group not in ("unit", "story", "skill") or not key.isdecimal():
                raise ValueError("Unexpected icon")
            png = base64.b64decode(value.removeprefix("data:image/png;base64,"), validate=True)
            if not png.startswith(bytes.fromhex("89504e470d0a1a0a")):
                raise ValueError(f"Invalid PNG for {group} {key}")
            if group == "story":
                filename = f"{key}.png"
            elif group == "unit" and key in owners:
                filename = f"{owners[key]}.png"
            else:
                filename = f"{group}-{key}.png"
            path = web / "portraits" / filename
            if not path.exists() or path.read_bytes() != png:
                path.write_bytes(png)
            images[key] = filename
        print(f"{group}: {len(images)} icons")
    content = json.dumps(export, ensure_ascii=False, separators=(",", ":"))
    if re.search(r"(?i)\b[a-z]:[\\/]|file://|discord(?:app)?\.com/api/webhooks/", content):
        raise ValueError("Private location in display export")
    (web / "display.json").write_text(content + "\n", encoding="utf-8", newline="\n")
    # Keep the standalone copy self-contained even after packaging external icons.
    write_local(local)
    print(f"{local['source']} / {len(local['effects'])} effect groups")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    package(parser.parse_args().source)
