# Ecosystem and data contracts

Pre-implementation reference · [Home](../README.md) · [Community behavior](COMMUNITY.md) · [Hosting decision and milestones](https://github.com/ImaterialC/A/blob/main/Yuni-s-Lexicon/Plans/2026-12-28-foundation.md)

## Ownership

| Boundary | Authority and permitted flows |
|---|---|
| PriconneRe-TL | Canonical JP and EN, aliases, avoid, voice, rules and translation assets. Yuni reads an approved Git snapshot. |
| Yuni repository | Portal, community service specifications, schema and migration history, reviewed supplemental provenance, portrait references, public aggregate snapshots, decision receipts and local editor/auditor design. |
| Static release | Derived public allowlist only. Search runs in the browser. Community failure leaves the catalog readable. |
| Yuni private runtime | One Worker serves web API and Discord interactions. D1 stores live data. Only sanitized exports go to Git. |
| Local workstation | Editor drafts, read-only corpus inspection, rebuildable SQLite index, private evidence and encrypted backups. No remote command may access local files. |
| Companion tools | Investigate Mimi for TXT correction and Misora for Story and LipSync handling. Confirm adapter coverage before reuse. Quria can consume approved spellings. Integration is unverified. |

## Glossary ingestion and editing

Initial reference [PriconneRe-TL master at 89f94f1](https://github.com/ImaterialC/PriconneRe-TL/tree/89f94f17f387b5aafa69801909caef812f49bd88/docs/glossary). Read [manifest](https://github.com/ImaterialC/PriconneRe-TL/blob/89f94f17f387b5aafa69801909caef812f49bd88/docs/glossary/manifest.json), [contract](https://github.com/ImaterialC/PriconneRe-TL/blob/89f94f17f387b5aafa69801909caef812f49bd88/docs/glossary/CONTRACT.md) and matching [tools](https://github.com/ImaterialC/PriconneRe-TL/tree/89f94f17f387b5aafa69801909caef812f49bd88/tools/glossary). Recheck the approved revision at release time.

1. Load the nine v4 domains together. Characters own identity and voice. Nicknames, guilds, locations, terms, variants, units, rules and honorifics have distinct semantics. The old single glossary.json path is obsolete. Fail a refresh on unsupported schema, missing domains, broken links or duplicate identities. Keep the last valid revision.
2. Export only reviewed display fields. Record source commit, domain, stable source ID, export version and generation time. Use reviewed stable mappings for records without IDs. Never use array positions or English labels as persistent keys. Track the catalog version used by the API. On mismatch retain read access and suspend affected writes.
3. Use separate identifiers for glossary entries, source units and artwork. For example, character 1006 maps to reference unit 127801 in the baseline. Verify the actual portrait and redistribution permission independently. Use reviewed thumbnails, credit and fallback. Unknown costumes never invent an identity.
4. For Official Global, store status, exact spelling, evidence reference, locale, revision and review date in a Yuni evidence record initially. Distinguish unverified, verified and confirmed unavailable. Legacy_Global is a research lead. Require an attributed match before showing the badge. Keep exceptions distinct from origin. A verified spelling may match current EN or appear in avoid. Render Other Avoid after removing displayed duplicates. Preserve the original avoid semantics. A future upstream schema change requires separate validation across consumers and retirement of redundant metadata.
5. The local editor presents a searchable grid and a detail panel for relationships, aliases and voice. Save a draft against a pinned base. Show before and after, validation, impact and rationale. Reject stale drafts until reviewed again. Export a proposed change for separate source review. The live portal never receives Git write credentials. Full DB-backed validation stays local using the upstream contract. Report a narrower static check accurately.

## Logical records and operations

| Record | Invariant |
|---|---|
| Entry and candidate | One stable candidate per entry and reviewed spelling. Attach multiple labels. Preserve historical links on rename or merge. |
| Suggestion | Entry, proposed text, optional reason, private author reference, moderation state and timestamps. |
| Account and reaction | One internal account per Discord ID. One reaction per account and candidate. Clear removes the reaction. |
| Round and ballot | Frozen candidate set, rules, UTC window and status. Unique account and round. Enforce membership and open state at write time. |
| Decision | Entry, source SHA, before and selected candidates, evidence, totals as of close, rationale, state, audit reference and eventual upstream SHA. Supersede by a linked new decision. |

Proposed public reads cover entry summaries, candidate pages and round status. Authenticated operations set a reaction, submit a suggestion or set a ballot. Staff operations review submissions and manage rounds. Route both clients through shared authorization and validation. Bound queries by indexed keys and page size. Use atomic writes with unique constraints and request deduplication. Reject stale versions. Derive counts from committed rows or reconcile them before publishing. Anonymized exports contain no user IDs or free text awaiting review.

## Trust and recovery

- Browser login uses [Discord OAuth2](https://docs.discord.com/developers/topics/oauth2) authorization code with identify only. Verify state, fixed callback and a short-lived one-use browser-bound exchange. Keep provider credentials in [Worker secrets](https://developers.cloudflare.com/workers/configuration/secrets/). Use short-lived in-memory sessions and explicit allowed origins. Never put reusable credentials in URLs, static files, logs or local storage. Check authorization on the server, including staff and guild scope.
- For [Discord HTTP interactions](https://docs.discord.com/developers/interactions/overview), verify the signature over timestamp and raw body using a maintained library before parsing. Handle PING, reject invalid signatures, stale timestamps and replayed writes. Use the verified actor. Acknowledge or defer within [three seconds](https://docs.discord.com/developers/interactions/receiving-and-responding). Check actual free-tier CPU and latency before release.
- Escape submitted text and suppress unintended mentions. Apply rate limits and moderator review. Before public voting publish privacy, deletion, retention and appeal procedures. Minimize identifiers and define how withdrawn accounts affect open and archived counts. Never expose raw voter lists.
- Before changes back up private data outside Git, restore to an isolated instance and compare counts, unique constraints, closed results and revision links. On inconsistency disable writes, reconcile and preserve evidence. Publish reviewed aggregate snapshots on closure and periodic maintenance. Never reconstruct individual votes from aggregates.

## Local impact audit

Start from a recorded decision. Bind source and proposed revisions, scope, file hashes and scanner version. Default to tracked files at a fixed commit. Offer a separately labeled local inventory including untracked work. Never combine counts without deduplication.

| Input under src/BepInEx/Translation/en | Required handling |
|---|---|
| Text/**/*.txt | Preserve original JP keys and byte evidence. Separate exact literal, whitespace alias, regex r: and sr:, special files, comments and exclusions. Check regex coverage before declaring a gap. Protect %3D, literal backslash-n, placeholders, honorifics and balanced tags. |
| RedirectedResources/**/*.unity3d | Detect Story and LipSync structures. Record bundle hash, object identity, command or field and stable line locator. Match original JP only with verified provenance. Mark missing originals, partial coverage, unsupported objects and read failures explicitly. |

Report confirmed candidates, ambiguous prose, exclusions, unreadable inputs and untouched files separately. A mention cannot identify a speaker. Never use adjacent dump lines as proof. Wyrm in a verified name field and Jadewyrm's Roost must produce different results. Keep archives and backup files outside ordinary totals. Offline hits cannot establish runtime behavior. Rehash inputs and reject changed files before handoff. No bulk replacement, repacking or automatic release. A correction task must retain before values, validation results and rollback references.
