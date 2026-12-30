"""Combine the local display export with the same glossary revision on both surfaces."""
import json
import subprocess

from build_catalog import DOMAINS, display_index


def snapshot(data):
    # Only the fields needed by the reader. Glossary text comes from the selected commit.
    result = {k: data[k] for k in ("generated", "exportVersion", "skills", "translations",
                                    "profileFallback", "effects")}
    result["icons"] = {group: {str(k): v for k, v in values.items()}
                       for group, values in data["icons"].items()}
    result["identities"] = {
        str(entry["id"]): {k: entry[k] for k in ("jp", "dbNames", "artSource", "artAmbiguous") if k in entry}
        for entry in data["characters"] + data["story"]
    }
    names = {row["id"]: row for row in data["audit"]["characters"]}
    variants = {row["jp"]: row for row in data["audit"]["variants"]}
    result["units"] = []
    for row in data["units"]:
        unit = {k: row[k] for k in ("id", "glossary", "kind", "jp", "profile", "skills", "effects") if k in row}
        owner = names[row["glossary"]]
        if row["kind"] != "group" and row["en"] != owner["en"]:
            variant = variants[row["jp"].rsplit("（", 1)[-1].rstrip("）")]
            if row["en"] != f"{owner['en']} ({variant['en']})":
                raise ValueError(f"Review variant label for {row['id']}")
            unit["variant"] = variant["id"]
        result["units"].append(unit)
    return result


def assemble(export, audit, sha):
    manifest = audit["manifest"]
    if manifest["schema_version"] != 4 or manifest["files"] != {d: f"{d}.json" for d in DOMAINS}:
        raise ValueError("Review the changed glossary contract before publishing")
    seen = set()
    for domain in ("characters", "nicknames", "guilds", "locations", "terms", "variants"):
        if not audit[domain]:
            raise ValueError(f"Empty {domain}")
        for row in audit[domain]:
            if row.get("status", "active") != "active":
                continue
            key = row["id"]
            if type(key) is not int or key <= 0 or key in seen:
                raise ValueError(f"Invalid or duplicate glossary ID in {domain}")
            seen.add(key)

    names = display_index(audit["characters"])
    variants = {r["id"]: r["en"] for r in audit["variants"] if r.get("status", "active") == "active"}
    references = audit["units"]["references"]
    data = dict(export, audit=audit, source=sha, domain=" / ".join(DOMAINS))
    evidence = data.pop("identities")
    data["units"] = []
    characters = {}

    def identity(name):
        extra = evidence.get(str(name["id"]), {})
        if extra.get("jp") != name["jp"]:
            extra = {}
        return {**name, "related": [], "dbNames": [], **extra}

    for row in export["units"]:
        unit = row.copy()
        uid, owner = unit["id"], unit["glossary"]
        name = names[owner]
        if unit["kind"] != "variant" and references.get(str(uid)) != owner:
            raise ValueError(f"Refresh the local roster for reassigned unit {uid}")
        if unit["kind"] == "reference":
            characters[owner] = dict(identity(name), reference=uid)
        if unit["kind"] == "group":
            unit["members"] = name["members"]
        else:
            unit["members"] = [owner]
            unit["en"] = name["en"]
            if "variant" in unit:
                unit["en"] += " (" + variants[unit.pop("variant")] + ")"
        data["units"].append(unit)
    for unit in data["units"]:
        if not unit["members"] or any(member not in characters for member in unit["members"]):
            raise ValueError(f"Missing character for unit {unit['id']}")
    story = {key: identity(name) for key, name in names.items()
             if key not in characters and not name.get("members") and "entity_id" not in name}
    identities = characters | story
    for name in names.values():
        if "entity_id" in name:
            identities[name["entity_id"]]["related"].append(name)
    data["icons"] = dict(export["icons"])
    data["icons"]["story"] = {k: v for k, v in export["icons"]["story"].items()
                              if k in evidence and story.get(int(k), {}).get("jp") == evidence[k]["jp"]}
    data.update(characters=list(characters.values()), story=list(story.values()))
    for domain in ("locations", "terms"):
        data[domain] = list(display_index(audit[domain]).values())
    return data


def local_catalog(export, repo):
    def git(*args):
        return subprocess.check_output(["git", "--no-replace-objects", "-C", str(repo), *args])
    sha = git("log", "-1", "--format=%H", "--", "docs/glossary").decode().strip()
    audit = {k: json.loads(git("cat-file", "blob", f"{sha}:docs/glossary/{k}.json"))
             for k in ("manifest", *DOMAINS)}
    return assemble(export, audit, sha)
