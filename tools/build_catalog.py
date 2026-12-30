"""Build a standalone local catalog: python tools/build_catalog.py PATH_TO_PRICONNERE_TL MASTER_DB [--cdn CDN_ROOT]"""
import argparse
import base64
from collections import Counter, defaultdict
import hashlib
import importlib
import re
import sqlite3
import sys
from contextlib import closing
import json
import os
import subprocess
import tempfile
from datetime import datetime, timezone
from pathlib import Path

PIN = "2622d355d2c760680676dd59ca5740d082c930a3"
ROOT = Path(__file__).resolve().parents[1]
DOMAINS = ("characters", "nicknames", "guilds", "locations", "terms",
           "variants", "units", "rules", "honorifics")
FIELDS = ("id", "jp", "en", "aliases_jp", "avoid", "entity_id", "members", "subtype")


def blob(repo, path):
    # Read immutable objects, ignoring working-tree edits and local Git replacements.
    return subprocess.check_output(
        ["git", "--no-replace-objects", "-C", str(repo), "cat-file", "blob", f"{PIN}:{path}"]
    )


def load_catalog(repo, database):
    # Reuse only the reviewed reference reader from the same fixed upstream commit.
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        package = root / "pinned_glossary"
        package.mkdir()
        (package / "__init__.py").touch()
        for module in ("catalog", "units", "unit_name_composer"):
            (package / f"{module}.py").write_bytes(blob(repo, f"tools/glossary/{module}.py"))
        sys.path.insert(0, tmp)
        try:
            catalog = importlib.import_module("pinned_glossary.catalog")
            resolver = importlib.import_module("pinned_glossary.units")
        finally:
            sys.path.pop(0)
        source = root / "docs/glossary"
        source.mkdir(parents=True)
        for name in ("manifest", *DOMAINS):
            filename = f"{name}.json"
            (source / filename).write_bytes(blob(repo, f"docs/glossary/{filename}"))
        catalog.rule_view(source)  # native v4 structure, ownership and unit links
        domains = catalog.domains("characters", "locations", "terms", root=source)
        uri = database.resolve(strict=True).as_uri() + "?mode=ro"
        with closing(sqlite3.connect(uri, uri=True)) as db:
            db.execute("BEGIN")
            # Use the pinned resolver on this same SQLite snapshot.
            links = resolver._resolve(db, source)
            data = roster(db, links, display_index(domains["characters"]))
        for domain in ("locations", "terms"):
            data[domain] = list(display_index(domains[domain]).values())
        data["audit"] = {name: json.loads((source / f"{name}.json").read_bytes())
                         for name in ("manifest", *DOMAINS)}
        return data


def display_index(rows):
    active = {r["id"]: r for r in rows if r.get("status", "active") == "active"}
    if not active:
        raise ValueError("No active entries")
    result = {}
    for key, row in active.items():
        for field in ("aliases_jp", "avoid", "members"):
            if not isinstance(row.get(field, []), list):
                raise ValueError(f"Invalid {field} in {key}")
        for text in (row["jp"], row["en"], *row.get("aliases_jp", []), *row.get("avoid", [])):
            if not isinstance(text, str) or not text.strip():
                raise ValueError(f"Invalid name in {key}")
        links = list(row.get("members", []))
        if "entity_id" in row:
            links.append(row["entity_id"])
        for target in links:
            if (type(target) is not int or target not in active or target == key
                    or "entity_id" in active[target]):
                raise ValueError(f"Broken character reference in {key}")
        result[key] = {field: row[field] for field in FIELDS if field in row}
    return result


SLOTS = (
    "union_burst", "union_burst_evolution",
    *(f"main_skill_{n}" for n in range(1, 11)),
    "main_skill_evolution_1", "main_skill_evolution_2", "main_skill_revolution_1",
    "ex_skill_1", "ex_skill_evolution_1", "sp_union_burst",
    "sp_skill_1", "sp_skill_2", "sp_skill_3", "sp_skill_evolution_1", "sp_skill_revolution_1",
)


def roster(db, links, names):
    db.row_factory = sqlite3.Row
    # Require complete roster records. Summons and dialogue subcards can have
    # their own IDs and skill slots, even when they cannot be unlocked.
    records = db.execute("""
        SELECT d.unit_id, d.unit_name, d.kana, d.comment, d.rarity, d.atk_type,
               d.search_area_width, b.unit_name AS background_name, u.unit_name AS unlock_name,
               p.age, p.birth_month, p.birth_day, p.blood_type, p.favorite, p.guild,
               p.race, p.height, p.weight, p.catch_copy, p.self_text, p.voice
        FROM unit_data d
        JOIN unit_profile p USING(unit_id)
        JOIN unit_background b USING(unit_id)
        JOIN unlock_unit_condition u USING(unit_id)
        JOIN unit_skill_data s USING(unit_id)
        ORDER BY d.unit_id
    """)
    slots = {row["unit_id"]: row for row in db.execute(
        "SELECT unit_id," + ",".join(SLOTS) + " FROM unit_skill_data")}
    skill_rows = {sid: (name, description, icon) for sid, name, description, icon in db.execute(
        "SELECT skill_id, name, description, icon_type FROM skill_data")}
    overrides = {}
    for uid, key, value in db.execute("""
        SELECT unit_id, unknown_3, unknown_4 FROM unit_profile_display_override
        WHERE unknown_3 != '' ORDER BY unit_id, unknown_1
    """):
        overrides.setdefault(uid, []).append([key, value])

    characters, units, skills = {}, {}, {}
    for record in records:
        profile = dict(record)
        uid = profile.pop("unit_id")
        link = links["units"][str(uid)]
        owner = link["owner"]
        if uid in units or owner not in names or "entity_id" in names[owner]:
            raise ValueError(f"Duplicate or unresolved roster unit {uid}")
        name = names[owner]
        members = name.get("members", [])
        if members:
            if link["reason"] != "reference" or len(set(members)) != len(members) or len(members) < 2:
                raise ValueError(f"Invalid group reference {uid}")
            kind = "group"
        elif link["reason"] == "reference":
            if owner in characters:
                raise ValueError(f"Duplicate reference unit for {owner}")
            kind = "reference"
            characters[owner] = dict(name, reference=uid, related=[], dbNames=[])
        elif link["reason"] == "variant":
            kind = "variant"
        else:
            raise ValueError(f"Unreviewed unit relation {uid}")
        if not members and not link["display"]:
            raise ValueError(f"Unresolved unit display {uid}")
        unit = dict(id=uid, glossary=owner, kind=kind, members=members or [owner],
                    jp=profile.pop("unit_name"), profile=profile, skills=[])
        # Keep a group as an ordered list of IDs. The view composes its label.
        if not members:
            unit["en"] = link["display"]
        if uid in overrides:
            profile["overrides"] = overrides[uid]
        for slot in SLOTS:
            sid = slots[uid][slot]
            if sid and sid > 0:
                if sid not in skill_rows:
                    raise ValueError(f"Missing skill {sid} on unit {uid}")
                skills[sid] = skill_rows[sid]
                unit["skills"].append([slot, sid])
        units[uid] = unit

    if not characters:
        raise ValueError("Empty master roster")
    for unit in units.values():
        for member in unit["members"]:
            if member not in characters:
                raise ValueError(f"Missing reference for member {member}")
    # Absence from the roster alone does not confer NPC status.
    story = {key: dict(name, related=[], dbNames=[]) for key, name in names.items()
             if key not in characters and not name.get("members") and "entity_id" not in name}
    # Only use exact Japanese names from the master. Story IDs are glossary
    # identifiers and have no numeric relationship to game artwork IDs.
    by_name = {}
    for entry in story.values():
        by_name.setdefault(entry["jp"], []).append(entry)
    for table in ("unit_data", "unit_enemy_data"):
        for jp, uid in db.execute(f"SELECT unit_name, unit_id FROM {table} ORDER BY unit_id"):
            matches = by_name.get(jp, [])
            if len(matches) == 1:
                matches[0].setdefault("artCandidates", []).append([table, uid])
    identities = characters | story
    for name in names.values():
        if "entity_id" in name:
            identities[name["entity_id"]]["related"].append(name)
    # A real-world portrait belongs to an existing resolved card. Require
    # agreement with the independently resolved source, including alternate art.
    for source, jp in db.execute("SELECT unit_id, unit_name_jp FROM actual_unit_background ORDER BY unit_id"):
        card = units.get(source - source % 100 + 1)
        if not card or card["kind"] == "group" or source % 100 not in (31, 32):
            continue
        owner = card["glossary"]
        if links["comment_sources"].get(str(source)) != owner:
            continue
        character = characters[owner]
        if jp and jp != character["jp"] and jp not in character["dbNames"]:
            character["dbNames"].append(jp)
    return {
        "source": PIN, "domain": " / ".join(DOMAINS),
        "exportVersion": 7, "story": list(story.values()),
        "generated": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "characters": list(characters.values()), "units": list(units.values()), "skills": skills,
    }


def story_portraits(story, cdn, reader):
    """Use a fresh focus and matching face in the same speaker turn only."""
    import UnityPy

    root = reader.resolve(strict=True)
    sys.path.insert(0, str(root))
    try:
        from src.config import DEFAULT_FALLBACK_UNITY_VERSION
        from src.story_deserializer import deserialize_story_raw
    finally:
        sys.path.pop(0)

    UnityPy.config.FALLBACK_UNITY_VERSION = DEFAULT_FALLBACK_UNITY_VERSION
    directory = cdn / "a/storydata"
    counts = Counter(row["jp"] for row in story)
    wanted = {jp for jp, count in counts.items() if count == 1}
    if not wanted:
        return {}
    # JSON is only a shortlist. It cannot establish which portrait spoke.
    pattern = re.compile(b"|".join(re.escape(jp.encode()) for jp in sorted(wanted)))
    icons = {p.stem[10:]: p for p in (directory / "backlogicon").glob("icon_unit_*.png")}
    votes = defaultdict(Counter)
    sources = defaultdict(dict)
    speakers = defaultdict(set)
    skipped = 0
    for file in sorted((directory / "assetbundle").glob("storydata_*.unity3d")):
        sid = file.stem.removeprefix("storydata_")
        if not re.fullmatch(r"\d{7}", sid):
            continue
        summary = directory / "data" / sid / (file.stem + ".json")
        if summary.is_file() and not pattern.search(summary.read_bytes()):
            continue
        try:
            bundle = UnityPy.load(file.read_bytes())
            scripts = [o for o in bundle.objects if o.type.name == "TextAsset"]
            if len(scripts) != 1:
                skipped += 1
                continue
            script = scripts[0].read().m_Script
            commands = deserialize_story_raw(script.encode("utf-8", "surrogateescape"))
        except (ValueError, EOFError, OSError, UnicodeError) as exc:
            print(f"Story {sid} · skipped {type(exc).__name__}")
            skipped += 1
            continue
        focus = face = None
        for command, args in commands:
            if command.name == "FOCUS":
                focus = args[0] if len(args) == 1 and args[0] in icons else None
                face = None
            elif command.name == "FACE":
                face = args[0] if args else None
            elif command.name == "PRINT":
                name = args[0] if args else ""
                if focus and focus == face and name in wanted:
                    votes[name][focus] += 1
                    sources[name].setdefault(focus, sid)
                    speakers[focus].add(name)
                focus = face = None
            elif command.name in ("TOUCH", "GOTO", "CHOICE", "TAG", "LOG", "TITLE"):
                focus = face = None
    result = {}
    for name, matches in votes.items():
        # A costume can have multiple poses. Require repeated attribution
        # and a unique leading pose. Never turn a tie into an identity.
        top = matches.most_common(2)
        art, turns = top[0]
        if turns < 2 or len(speakers[art]) != 1 or (len(top) > 1 and top[1][1] == turns):
            continue
        result[name] = (icons[art], ["story", art, sources[name][art], turns])
    print(f"Story focus & face · {len(result)} recurring speakers, {skipped} unreadable bundles")
    return result


def local_icons(data, cdn, reader=None):
    icons = {"unit": {}, "skill": {}, "story": {}}
    if not cdn:
        return icons

    def include(group, key, path):
        try:
            content = path.read_bytes()
        except FileNotFoundError:
            return
        if content.startswith(b"\x89PNG\r\n\x1a\n"):
            icons[group][key] = "data:image/png;base64," + base64.b64encode(content).decode("ascii")

    for unit in data["units"]:
        # 1-star and 2-star cards use the initial artwork. The next tier is 3-star.
        uid = unit["id"]
        art = uid + (30 if unit["profile"]["rarity"] >= 3 else 10)
        include("unit", uid, cdn / "a/unit/icon" / f"icon_unit_{art}.png")
    portraits = story_portraits(data["story"], cdn, reader) if reader else {}
    for entry in data["story"]:
        candidates = entry.pop("artCandidates", [])
        if entry["jp"] in portraits:
            path, evidence = portraits[entry["jp"]]
            include("story", entry["id"], path)
            if entry["id"] in icons["story"]:
                entry["artSource"] = evidence
                continue
        # Identical assets often occur on multiple enemy rows.
        choices = {}
        for table, uid in candidates:
            path = cdn / "a/unit/icon" / f"icon_unit_{uid}.png"
            if path.is_file():
                choices.setdefault(path.read_bytes(), (table, uid, path))
        if len(choices) == 1:
            table, uid, path = next(iter(choices.values()))
            include("story", entry["id"], path)
            if entry["id"] in icons["story"]:
                entry["artSource"] = [table, uid]
        elif choices:
            entry["artAmbiguous"] = len(choices)
    types = {icon for _, _, icon in data["skills"].values() if icon}
    for icon in types:
        include("skill", icon, cdn / "a/icon/skill" / f"icon_skill_{icon}.png")
    print(f"CDN portraits {len(icons['unit'])}/{len(data['units'])}, "
          f"NPC/story portraits {len(icons['story'])}/{len(data['story'])}, "
          f"skill icons {len(icons['skill'])}/{len(types)}")
    return icons


def fan_translations(data, folder):
    """Read the current local literals, exporting only text used in the catalog."""
    names = [name for name, _, _ in data["skills"].values()]
    descriptions = [desc for _, desc, _ in data["skills"].values()]
    profiles = [u["profile"][field] for u in data["units"]
                for field in ("catch_copy", "comment", "self_text")]
    facts = []
    real_names = {name for character in data["characters"] for name in character["dbNames"]}
    for unit in data["units"]:
        profile = unit["profile"]
        facts.extend(profile[field] for field in ("guild", "voice", "race", "age", "blood_type",
                                                   "height", "weight", "favorite"))
        for pair in profile.get("overrides", []):
            facts.extend(pair)
        for field in ("background_name", "unlock_name"):
            if profile[field] and profile[field] != unit["jp"]:
                real_names.add(profile[field])
    profile_keys = {s for s in profiles + facts + list(real_names)
                    if isinstance(s, str) and re.search(r"[\u3040-\u30ff\u3400-\u9fff]", s)}
    requested = set(filter(None, names + descriptions)) | profile_keys

    def decode(text):
        return text.replace("%3D", "=").replace("%3d", "=").replace(
            r"\n", "\n").replace("\r\n", "\n").replace("\r", "\n")

    # Some unit comments are wrapped in the DB but stored on one line in TXT.
    # Leave spaces, punctuation, and character widths intact.
    wanted = {decode(key).replace("\n", "") for key in requested}
    exact, unwrapped = {}, {}
    paths = sorted(folder.rglob("*.txt"))
    if not paths:
        raise FileNotFoundError(f"No translation TXT files under {folder}")
    for path in paths:
        with path.open(encoding="utf-8-sig") as lines:
            for number, line in enumerate(lines, 1):
                line = line.rstrip("\r\n")
                if line.lstrip().startswith(("//", "#", "r:", "sr:")):
                    continue
                if line.count("=") != 1:
                    continue
                key, value = map(decode, line.split("=", 1))
                flat = key.replace("\n", "")
                if flat not in wanted or not value.strip() or key == value:
                    continue
                source = f"{path.relative_to(folder.parent).as_posix()}:{number}"
                exact.setdefault(key, {}).setdefault(value, source)
                unwrapped.setdefault(flat, {}).setdefault(value, source)

    result = {}
    for original in sorted(requested):
        key = decode(original)
        matches = exact.get(key) or unwrapped.get(key.replace("\n", ""), {})
        if len(matches) == 1:
            result[original] = next(iter(matches.items()))
    # Profile-only fallback. A story name may differ from its display form by a
    # space between surname and given name. Never apply that rule to skill text.
    missing = {}
    for key in profile_keys - result.keys():
        flat = decode(key).replace("\n", "")
        if flat in unwrapped:
            continue
        if key in real_names:
            flat = flat.replace(" ", "").replace("　", "")
        missing.setdefault(flat, []).append(key)
    candidates = {}
    for path in sorted((folder.parent / "Character").glob("*.txt")):
        with path.open(encoding="utf-8-sig") as lines:
            for number, line in enumerate(lines, 1):
                if line.lstrip().startswith(("//", "#", "r:", "sr:")) or line.count("=") != 1:
                    continue
                key, value = map(decode, line.rstrip("\r\n").split("=", 1))
                if not value.strip() or key == value:
                    continue
                flat = key.replace("\n", "")
                if path.name == "5_NamesStory.txt":
                    flat = flat.replace(" ", "").replace("　", "")
                for original in missing.get(flat, []):
                    if original in real_names and path.name != "5_NamesStory.txt":
                        continue
                    candidates.setdefault(original, {}).setdefault(value, f"Character/{path.name}:{number}")
    data["profileFallback"] = {k: next(iter(v.items())) for k, v in candidates.items() if len(v) == 1}
    for label, fields in (("Skill names", names), ("Skill descriptions", descriptions)):
        print(f"{label} · local TXT matches {sum(s in result for s in fields)}/{sum(map(bool, fields))}")
    available = result.keys() | data["profileFallback"].keys()
    print(f"Profile descriptions · local TXT matches {sum(s in available for s in profiles)}/{sum(map(bool, profiles))}")
    print(f"Profile strings with Japanese script · {len(profile_keys & result.keys())} MasterDB, "
          f"{len(data['profileFallback'])} Character, {len(profile_keys)} distinct keys")
    return result


def skill_effects(data, folder, database, state_path):
    """Join local popup translations by Mimi identity without executing XUnity rules."""
    if not state_path.is_file():
        print("Skill popup mapping unavailable: missing Mimi state")
        return {}
    state = json.loads(state_path.read_bytes())
    with database.open("rb") as handle:
        digest = hashlib.file_digest(handle, "sha256").hexdigest()
    if digest != state["last_synced_db_sha256"]:
        print("Skill popup mapping unavailable: Mimi state is for another master DB")
        return {}

    rules = {}
    for path in sorted(folder.rglob("*.txt")):
        marker = None
        with path.open(encoding="utf-8-sig") as lines:
            for number, line in enumerate(lines, 1):
                line = line.rstrip("\r\n")
                if line.startswith("// mimi:sk="):
                    marker = line.removeprefix("// mimi:sk=")
                    continue
                if marker and line.startswith('r:"'):
                    pattern, sep, value = line.partition('"=')
                    if sep and value.strip():
                        source = f"{path.relative_to(folder.parent).as_posix()}:{number}"
                        rules.setdefault((marker, pattern), {}).setdefault(value, source)
                marker = None

    targets = {f"u{u['id']}:{slot}:s{sid}:default": (u, slot)
               for u in data["units"] for slot, sid in u["skills"]}
    effects = {}
    matched = translated = 0
    for gid, group in state["groups"].items():
        if group["removed"] or group["derived_db_sha256"] != digest:
            continue
        links = [targets[key] for key in group["popup_ids"] if key in targets]
        if not links:
            continue
        jp = [c["jp"] for c in group["clauses"] if c.get("jp")]
        if "".join(jp) != group["jp_popup"]:
            jp = [group["jp_popup"]]
        effect = {"jp": jp, "shared": bool(group.get("omitted_disputed"))}
        marker = gid + ":" + group["group_content_sha256"][:16]
        if group["status"] == "VERIFIED":
            for rule in group["compiled_rules"]:
                pattern = rule.partition('"=')[0]
                matches = rules.get((marker, pattern), {})
                if len(matches) != 1:
                    continue
                text, source = next(iter(matches.items()))
                # The popup contains runtime captures. Keep their ordinal labels
                # aligned with the Japanese template, never invent battle stats.
                text = re.sub(r"\$(\d+)", r"{\1}", text.replace(r"\n", "\n"))
                effect.update(en=text.replace("%3D", "="), source=source)
                break
        effects[gid] = effect
        for unit, slot in links:
            mapping = unit.setdefault("effects", {})
            if slot in mapping:
                raise ValueError(f"Ambiguous popup for {unit['id']} {slot}")
            mapping[slot] = gid
            matched += 1
            translated += int("en" in effect)
    print(f"Skill effects · {matched}/{len(targets)} slots mapped, {translated} with TXT")
    return effects


def build(repo, database, cdn, state_path, reader=None):
    data = load_catalog(repo, database)
    folder = repo / "src/BepInEx/Translation/en/Text/0_MasterDB"
    data["translations"] = fan_translations(data, folder)
    data["effects"] = skill_effects(data, folder, database, state_path)
    data["icons"] = local_icons(data, cdn, reader)
    print(f"{len(data['story'])} NPCs and story entries, {len(data['locations'])} locations, "
          f"{len(data['terms'])} terms")
    from display import local_catalog, snapshot
    write_local(local_catalog(snapshot(data), repo))


def render_catalog(data):
    web = ROOT / "web"
    html = (web / "page.html").read_text(encoding="utf-8")
    # JSON must not terminate its script element, even inside a quoted string.
    parts = {name: (web / name).read_text(encoding="utf-8")
             for name in ("catalog.css", "library.svg", "audit.js", "catalog.js")}
    parts["data"] = json.dumps(data, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c")
    for name, contents in parts.items():
        slot = f"<!--{name}-->"
        if html.count(slot) != 1:
            raise ValueError(f"Missing or repeated slot {name}")
        html = html.replace(slot, contents)
    return html


def write_local(data):
    html = render_catalog(data)
    output = ROOT / "index.html"
    with tempfile.NamedTemporaryFile(dir=ROOT, delete=False, prefix=".catalog-", suffix=".tmp") as file:
        staged = Path(file.name)
    try:
        staged.write_text(html, encoding="utf-8", newline="\n")
        os.replace(staged, output)
    finally:
        staged.unlink(missing_ok=True)
    print(f"{len(data['characters'])} characters, {len(data['units'])} units, "
          f"{len(data['skills'])} unique skills -> {output}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="PriconneRe-TL Git checkout containing the pin")
    parser.add_argument("database", type=Path, help="Local master_cdb_derived.db (read-only)")
    parser.add_argument("--cdn", type=Path, help="Local CDN root with extracted a/unit and a/icon PNGs")
    parser.add_argument("--story-reader", type=Path,
                        help="Trusted Kyouka checkout with src/story_deserializer.py for story portraits")
    parser.add_argument("--skill-state", type=Path,
                        default=ROOT.parent / "Leave-it-to-Mimi/data/skill_effects/state.json",
                        help="Local Mimi skill popup mapping for the same master DB")
    args = parser.parse_args()
    build(args.source, args.database, args.cdn, args.skill_state, args.story_reader)
