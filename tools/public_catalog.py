"""Publish the same reader as the standalone export, using the latest merged glossary."""
import hashlib
import json
import os
from build_catalog import ROOT, DOMAINS, render_catalog
from display import assemble
from release_guard import guard
import re
import urllib.error
import urllib.request

SITE = "https://imaterialc.github.io/Yuni-s-Lexicon/"
UPSTREAM = "ImaterialC/PriconneRe-TL"
COLLECTIONS = ("characters", "nicknames", "guilds", "locations", "terms", "variants")
ICON = "fav_push_notif_129301.png"


def read_json(url, token=None):
    headers = {"Authorization": f"Bearer {token}"} if token else {}
    with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=25) as response:
        return json.load(response)


def revision():
    commits = read_json(f"https://api.github.com/repos/{UPSTREAM}/commits"
                        "?sha=master&path=docs/glossary&per_page=1", os.environ["GH_TOKEN"])
    sha = commits[0]["sha"]
    if not re.fullmatch("[a-f0-9]{40}", sha):
        raise ValueError("Unexpected upstream revision")
    return sha


def project(sha):
    base = f"https://raw.githubusercontent.com/{UPSTREAM}/{sha}/docs/glossary/"
    audit = {key: read_json(base + key + ".json") for key in ("manifest", *DOMAINS)}
    export = json.loads((ROOT / "web/display.json").read_bytes())
    return assemble(export, audit, sha), audit


def publish_icons(catalog, output):
    for group, images in catalog["icons"].items():
        directory = {"skill": "skills", "unit": "portraits", "story": "portraits"}[group]
        folder = output / directory
        folder.mkdir(exist_ok=True)
        for key, name in images.items():
            if not re.fullmatch(r"(?:unit-|skill-)?[0-9]+[.]png", name) or not key.isdecimal():
                raise ValueError("Unexpected image path")
            png = (ROOT / "web/portraits" / name).read_bytes()
            if not png.startswith(bytes.fromhex("89504e470d0a1a0a")):
                raise ValueError(f"Invalid {group} icon for #{key}")
            fingerprint = hashlib.sha256(png).hexdigest()[:16]
            filename = f"{key}-{fingerprint}.png"
            (folder / filename).write_bytes(png)
            images[key] = f"{directory}/{filename}"
        print(f"Publishing {len(images)} {group} icons")


def build():
    sha = revision()
    live = None
    try:
        live = read_json(SITE + "release.json?run=" + os.environ["GITHUB_RUN_ID"])
    except urllib.error.HTTPError as error:
        if error.code != 404:
            raise
    if live and live["source"] == sha and live["publisher"] == os.environ["GITHUB_SHA"]:
        print("Public edition already current.")
        return
    catalog, audit = project(sha)
    output = ROOT / "_site"
    output.mkdir()
    publish_icons(catalog, output)
    page = render_catalog(catalog).encode()
    print(f"Publishing {len(catalog['units'])} units, {len(catalog['skills'])} skills, "
          f"{len(catalog['effects'])} effect groups")
    count = sum(row.get("status", "active") == "active"
                for key in COLLECTIONS for row in catalog["audit"][key])
    avatar = (ROOT / ICON).read_bytes()
    digest = hashlib.sha256(page + avatar).hexdigest()
    (output / "index.html").write_bytes(page)
    guard(output, audit, sha, live, SITE, ICON)
    if live and live["digest"] == digest:
        print("No public changes.")
        return
    release = dict(source=sha, publisher=os.environ["GITHUB_SHA"], digest=digest,
                   edition=live["edition"] + 1 if live else 1, count=count)
    (output / ICON).write_bytes(avatar)
    (output / "release.json").write_text(json.dumps(release), encoding="utf-8")
    with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as stream:
        print("changed=true", file=stream)
        for key, value in release.items():
            print(f"{key}={value}", file=stream)
    print(f"Publishing {release['count']} entries from {sha}")


if __name__ == "__main__":
    build()
