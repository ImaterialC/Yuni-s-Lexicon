"""Verify the published edition before sending one Discord announcement."""
import hashlib
import http.client
import json
import os
import re
import sys
import urllib.request

from public_catalog import SITE, ICON, UPSTREAM, read_json

GREETINGS = (
    "Boot sequence complete. Senpai, can you hear me? B-beep… good! Yuni’s Lexicon is open. ♪",
    "Executing transcription magic! Executing! …Oh. Finished already. Your copy, Senpai. ♪",
    "New edition detected. Initiating quiet library mode. BEEP— …volume correction complete.",
    "Senpai, Yuni requested a brief announcement. Processing her footnotes… estimated time, three days. Sending the link first.",
    "Order received. Deliver the latest Lexicon to Senpai. Route calculated… one click. *Pop-pi!*",
    "Index updated. Cross-references aligned. Praise from Yuni pending. …You may read ahead, Senpai.",
    "Chieru proposed a new greeting protocol. Che—chel— Critical error! Restoring standard announcement. ♪",
    "Transcription complete. Returning to standby in three… two… Senpai, you remembered your bookmark, yes?",
    "Friendship Club delivery! One revised Lexicon, zero overdue library fines. B-beep… an excellent result.",
    "Yuni said to put this somewhere you would find it. Location selected. Right here, Senpai. ♪",
    "Scanning for loose pages… none detected. Scanning for curious readers… ah! Welcome back, Senpai.",
    "New pages filed. Tea prepared for Yuni. Error… I lack hands. Please accept this link instead. *Pi-pi!*",
)
TITLES = ("Open Yuni’s Lexicon", "Browse the latest glossary", "Read the new edition", "Look up a translation")


def verify():
    digest = os.environ["DIGEST"]
    suffix = "?v=" + digest
    live = read_json(SITE + "release.json" + suffix)
    if live["digest"] != digest or live["publisher"] != os.environ["GITHUB_SHA"]:
        raise SystemExit("Pages is not serving this release. Discord skipped.")
    checksum = hashlib.sha256()
    for name in ("index.html", ICON):
        with urllib.request.urlopen(SITE + name + suffix, timeout=25) as response:
            content = response.read()
            checksum.update(content)
            if name == "index.html":
                images = re.findall(rb'"((?:portraits|skills)/[0-9]+-([0-9a-f]{16})[.]png)"', content)
    if checksum.hexdigest() != digest:
        raise SystemExit("Published HTML or avatar differs. Discord skipped.")
    for prefix in (b"portraits/", b"skills/"):
        links = [(path, tag) for path, tag in images if path.startswith(prefix)]
        if not links:
            raise SystemExit("Missing image references. Discord skipped.")
        path, fingerprint = links[0]
        with urllib.request.urlopen(SITE + path.decode("ascii"), timeout=25) as response:
            if hashlib.sha256(response.read()).hexdigest()[:16] != fingerprint.decode("ascii"):
                raise SystemExit("Published image differs. Discord skipped.")
        print(f"Verified live image {path.decode('ascii')} ({len(links)} references)")
    print(f"Verified edition {live['edition']} at {SITE} ({live['count']} entries, {live['source']})")


def announce():
    edition = int(os.environ["EDITION"])
    source = os.environ["SOURCE"]
    count = int(os.environ["COUNT"])
    payload = {
        "username": "Rosseta",
        "avatar_url": SITE + ICON + "?v=" + os.environ["DIGEST"][:12],
        "allowed_mentions": {"parse": []},
        "content": GREETINGS[(edition - 1) % len(GREETINGS)],
        "embeds": [{
            "title": TITLES[(edition - 1) % len(TITLES)] + " ↗",
            "url": SITE,
            "description": f"**Japanese → English** · {count:,} glossary entries\n"
                           f"[PriconneRe-TL · {source[:8]}](https://github.com/{UPSTREAM}/tree/{source}/docs/glossary)",
            "color": 0x126C67,
            "footer": {"text": f"Yuni’s Lexicon  •  Edition {edition}"},
        }],
    }
    hook = os.environ.get("YUNI_DISCORD_WEBHOOK", "").strip()
    match = re.fullmatch(r"https://(?:canary\.|ptb\.)?discord(?:app)?\.com(/api/(?:v\d+/)?webhooks/\d+/[\w.-]+)/?(?:\?.*)?", hook)
    if not match:
        raise SystemExit("Missing or invalid YUNI_DISCORD_WEBHOOK.")
    # No redirects or automatic POST retries. Never log a webhook path or response body.
    connection = http.client.HTTPSConnection("discord.com", timeout=25)
    try:
        connection.request("POST", match[1] + "?wait=true", json.dumps(payload).encode(),
                           {"Content-Type": "application/json", "User-Agent": "YuniLexicon/1.0"})
        response = connection.getresponse()
        if response.status != 200:
            raise SystemExit(f"Discord rejected the announcement (HTTP {response.status}).")
        message = json.load(response)
        if not message.get("id") or message["author"]["username"] != "Rosseta":
            raise ValueError
    except Exception:
        raise SystemExit("Discord delivery uncertain. Check the channel before rerunning.") from None
    finally:
        connection.close()
    print(f"Discord confirmed Rosseta’s announcement for edition {edition}.")


if __name__ == "__main__":
    {"verify": verify, "announce": announce}[sys.argv[1]]()
