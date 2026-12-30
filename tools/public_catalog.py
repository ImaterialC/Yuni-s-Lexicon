"""Build only the public glossary projection. Never read the offline index or a game DB."""
import hashlib
import json
import os
from pathlib import Path
import re
import urllib.error
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
SITE = "https://imaterialc.github.io/Yuni-s-Lexicon/"
UPSTREAM = "ImaterialC/PriconneRe-TL"
COLLECTIONS = ("characters", "nicknames", "guilds", "locations", "terms", "variants")
DOMAINS = (*COLLECTIONS, "units", "rules", "honorifics")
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


def text(value):
    if not isinstance(value, str) or not value.strip():
        raise ValueError("Expected nonempty display text")
    return value


def strings(values):
    if not isinstance(values, list):
        raise ValueError("Expected a list of strings")
    return [text(value) for value in values]


def project(sha):
    def fetch(name):
        return read_json(f"https://raw.githubusercontent.com/{UPSTREAM}/{sha}/docs/glossary/{name}.json")

    manifest = fetch("manifest")
    if manifest["schema_version"] != 4 or manifest["files"] != {d: f"{d}.json" for d in DOMAINS}:
        raise ValueError("Review the changed glossary contract before publishing")
    units = fetch("units")
    references = {}
    for unit, owner in units["references"].items():
        if not unit.isdecimal() or type(owner) is not int or owner in references:
            raise ValueError("Invalid unit reference")
        references[owner] = unit
    entries = {}
    for domain in COLLECTIONS:
        rows = fetch(domain)
        if not isinstance(rows, list) or not rows:
            raise ValueError(f"Empty or invalid collection {domain}")
        for row in rows:
            if row.get("status", "active") != "active":
                continue
            key = row["id"]
            if type(key) is not int or key <= 0 or key in entries:
                raise ValueError("Invalid or duplicate glossary ID")
            section = domain
            if domain == "characters":
                if row.get("members"):
                    section = "groups"
                elif row.get("entity_id"):
                    section = "names"
                elif key not in references:
                    section = "story"
            entry = dict(id=key, section=section, jp=text(row["jp"]), en=text(row["en"]),
                         aliases=strings(row.get("aliases_jp", [])), avoid=strings(row.get("avoid", [])))
            for field in ("subtype", "speaker_hint", "target_hint", "plural_en"):
                if field in row:
                    entry[field] = text(row[field])
            if row.get("voice", {}).get("calls_yuuki"):
                entry["address"] = text(row["voice"]["calls_yuuki"])
            if key in references:
                entry["unit"] = references[key]
            entry["links"] = [row["entity_id"]] if "entity_id" in row else row.get("members", [])
            entries[key] = entry

    def character(key):
        return type(key) is int and key in entries and entries[key]["section"] in ("characters", "story", "groups")

    if not references or not all(character(key) for key in references):
        raise ValueError("Broken reference roster")
    for row in entries.values():
        if not isinstance(row["links"], list) or any(
                target == row["id"] or not character(target) for target in row["links"]):
            raise ValueError(f"Invalid identity link for {row['id']}")
    honorifics = fetch("honorifics")
    policy = fetch("rules")["meta"]["policy"]
    return dict(source=sha, rows=list(entries.values()), policy=[
        text(policy[key]) for key in ("default_avatar_spelling", "long_vowels", "real_world_names", "source_scope")
    ] + [text(honorifics["policy"])])


def publish_portraits(catalog, output):
    # The glossary ID alone is insufficient if a unit is reassigned upstream.
    source = ROOT / "web" / "portraits"
    mapping = json.loads((source / "index.json").read_bytes())
    folder = output / "portraits"
    folder.mkdir()
    images = {}
    for row in catalog["rows"]:
        key = str(row["id"])
        if row["section"] not in ("characters", "groups", "story"):
            continue
        if mapping.get(key) != {"jp": row["jp"], "unit": row.get("unit")}:
            continue
        png = (source / f"{key}.png").read_bytes()
        if not png.startswith(bytes.fromhex("89504e470d0a1a0a")):
            raise ValueError(f"Invalid portrait for #{key}")
        # A changed image changes the HTML digest and bypasses cached thumbnails.
        fingerprint = hashlib.sha256(png).hexdigest()[:16]
        filename = f"{key}-{fingerprint}.png"
        (folder / filename).write_bytes(png)
        row["portrait"] = images[row["id"]] = f"portraits/{filename}"
    for row in catalog["rows"]:
        if row["section"] == "names" and len(row["links"]) == 1:
            parent = row["links"][0]
            if parent in images:
                row["portrait"] = images[parent]
    covered = sum("portrait" in row for row in catalog["rows"])
    print(f"Publishing {len(images)} portraits across {covered} entries")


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
    catalog = project(sha)
    web = ROOT / "web"
    # Export only these files to a fresh artifact directory.
    output = ROOT / "_site"
    output.mkdir()
    publish_portraits(catalog, output)
    html = (web / "public.html").read_text(encoding="utf-8")
    html = html.replace("<!--library-->", (web / "library.svg").read_text(encoding="utf-8"))
    html = html.replace("<!--css-->", (web / "catalog.css").read_text(encoding="utf-8"))
    html = html.replace("<!--script-->", (web / "public.js").read_text(encoding="utf-8"))
    payload = json.dumps(catalog, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c")
    page = html.replace("<!--data-->", payload).encode()
    avatar = (ROOT / ICON).read_bytes()
    digest = hashlib.sha256(page + avatar).hexdigest()
    if live and live["digest"] == digest:
        print("No public changes.")
        return
    release = dict(source=sha, publisher=os.environ["GITHUB_SHA"], digest=digest,
                   edition=live["edition"] + 1 if live else 1, count=len(catalog["rows"]))
    (output / "index.html").write_bytes(page)
    (output / ICON).write_bytes(avatar)
    (output / "release.json").write_text(json.dumps(release), encoding="utf-8")
    with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as stream:
        print("changed=true", file=stream)
        for key, value in release.items():
            print(f"{key}={value}", file=stream)
    print(f"Publishing {release['count']} entries from {sha}")


if __name__ == "__main__":
    build()
