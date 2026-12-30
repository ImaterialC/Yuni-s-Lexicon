"""Fail closed before Pages upload if the staged reader loses local content."""
import hashlib
import json
import urllib.request

from build_catalog import ROOT, render_catalog
from display import assemble


def require(condition, message):
    if not condition:
        raise ValueError("Release blocked: " + message)


def payload(page):
    marker = b'<script id="data" type="application/json">'
    require(page.count(marker) == 1, "missing unique reader payload")
    return json.loads(page.split(marker, 1)[1].split(b"</script>", 1)[0])


def preserve(previous, current):
    for section in ("characters", "story", "units", "locations", "terms"):
        ids = {row["id"] for row in current[section]}
        if section in ("characters", "story"):
            ids.update(r["id"] for r in current["characters"] + current["story"])
        missing = {row["id"] for row in previous[section]} - ids
        require(not missing, f"lost {section} IDs {sorted(missing)[:10]}")
    for section in ("skills", "effects", "translations", "profileFallback"):
        require(len(current[section]) >= len(previous[section]), f"reduced {section} coverage")
    for group, icons in previous["icons"].items():
        require(icons.keys() <= current["icons"][group].keys(), f"lost {group} artwork")
    units = {row["id"]: row for row in current["units"]}
    for old in previous["units"]:
        unit = units[old["id"]]
        label = str(unit["id"])
        for field, value in old["profile"].items():
            if value:
                require(unit["profile"].get(field), f"{label} lost profile field {field}")
        skills = dict(unit["skills"])
        for slot, sid in old["skills"]:
            require(slot in skills, f"{label} lost skill {slot}")
            desc = current["skills"][str(skills[slot])][1]
            require(desc or not previous["skills"][str(sid)][1], f"{label} lost description {slot}")
        for slot, gid in old.get("effects", {}).items():
            effect = current["effects"][unit["effects"][slot]]
            for lang in ("jp", "en"):
                require(effect.get(lang) or not previous["effects"][gid].get(lang),
                        f"{label} lost {lang} effect {slot}")


def guard(folder, audit, sha, live, site, avatar):
    page = (folder / "index.html").read_bytes()
    actual = payload(page)
    export = json.loads((ROOT / "web/display.json").read_bytes())
    expected = assemble(export, audit, sha)
    for group, images in expected["icons"].items():
        directory = "skills" if group == "skill" else "portraits"
        for key, filename in images.items():
            png = (ROOT / "web/portraits" / filename).read_bytes()
            tag = hashlib.sha256(png).hexdigest()[:16]
            path = f"{directory}/{key}-{tag}.png"
            require((folder / path).read_bytes() == png, f"changed image {path}")
            images[key] = path
    require(page == render_catalog(expected).encode(), "HTML or data differs from standalone renderer")
    for feature in ("createAudit", "profile", "skillChains", "skillEffects", "skillList",
                    "masterText", "portrait", "candidate", "community", "seeCharacter"):
        require(("function " + feature + "(").encode() in page, "missing " + feature)
    require(b"compare-icon" in page and b"Original JP" in page, "missing language switch")
    if live:
        with urllib.request.urlopen(site + "index.html?v=" + live["digest"], timeout=30) as response:
            old = response.read()
        with urllib.request.urlopen(site + avatar + "?v=" + live["digest"], timeout=30) as response:
            require(hashlib.sha256(old + response.read()).hexdigest() == live["digest"],
                    "previous edition digest mismatch")
        preserve(payload(old), actual)
    print("Release guard passed: shared HTML, display data, assets and prior coverage")
