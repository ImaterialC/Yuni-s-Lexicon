# Yuni's Lexicon

A public Japanese → English glossary for the [PriconneRe-TL](https://github.com/ImaterialC/PriconneRe-TL) fan translation. Fans will be able to compare spellings, propose alternatives and vote from the web or Discord. Translators will be able to review evidence and audit affected lines locally.

**Status · Documentation only.** No live site, bot, database or auditor exists yet. The first proposed milestone is a local read-only character catalog. No install or credentials are needed to review this design.

## Start here

| Reader | Entry point |
|---|---|
| Fans and translators | [What appears in the table and how voting works](docs/COMMUNITY.md) |
| Maintainers | [System boundaries, data contracts and local audit](docs/ECOSYSTEM.md) |
| Developers and AI assistants | [Working agreement](AGENTS.md) · [Portable handover](https://github.com/ImaterialC/A/blob/main/Yuni-s-Lexicon/Handovers/START-HERE.md) |
| Project owner | [Technology comparison, zero-cost limits and delivery milestones](https://github.com/ImaterialC/A/blob/main/Yuni-s-Lexicon/Plans/2026-12-28-foundation.md) |

## How a spelling changes

1. The portal reads the approved spelling from a pinned [glossary release](https://github.com/ImaterialC/PriconneRe-TL/tree/master/docs/glossary).
2. Fans compare candidates and share feedback on either surface. Everyone can read the catalog without signing in.
3. A maintainer records a decision and its evidence. A local audit identifies affected TXT entries and Unity bundles.
4. The translation project reviews and publishes any approved changes. The portal marks a spelling current only when the source revision contains it.

The community can see aggregate results and the reasons for decisions. Individual ballots, login records and extracted game scripts stay private.

**For web AI** · Give an assistant the [raw resume brief](https://raw.githubusercontent.com/ImaterialC/A/main/Yuni-s-Lexicon/Handovers/START-HERE.md) and the exact task you want it to perform. The brief includes links usable without a local checkout. Reading the brief alone grants no deployment or editing authority.
