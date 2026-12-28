# Community and Discord contract

Proposed behavior · [Home](../README.md) · [Data boundaries](ECOSYSTEM.md)

## Public catalog

Show Portrait, Japanese, Fan Translation, Official Global, Other Avoid and Community. Keep the approved English spelling prominent. Use visible text badges alongside color. Show a small portrait when publication is permitted, with a text fallback. Search Japanese, English, aliases and IDs. Preserve exact display punctuation. Ambiguous searches return a choice of entries.

| Portrait | Japanese | Fan Translation | Official Global | Other Avoid | Community |
|---|---|---|---|---|---|
| Character icon | ヴルム | **Wurm** 👍 52 👎 7 | Unverified | Wyrm 👍 21 👎 12 | + 1 proposal |

Illustrative totals only. [The source note](https://github.com/ImaterialC/PriconneRe-TL/blob/master/docs/glossary/QURIA_CHARACTER_NAMES.md) documents Wurm and the excluded spelling. Missing evidence of a Global name leaves its status unknown.

Expand the row to compare all alternatives, vote on each, view evidence and read the decision history. Show one candidate once per expanded list even if it carries multiple labels. The compact and expanded controls share state. On mobile use stacked cards. Support keyboard expansion, clear focus, pressed states and labels such as “Support Wurm”. Keep original Japanese visible.

## Suggestions and reactions

- Anyone can browse. Sign in with Discord to type an English spelling and optional reason. Preview plain text before submission. No public editing of approved fields. Reject blank, oversized and control-character input. Normalize whitespace and Unicode for duplicate lookup. Flag case and punctuation variants for review when identity is unclear. Never silently merge meaningful differences.
- An existing spelling opens its voting controls. New text enters a moderation queue. A moderator can publish, link a duplicate, hide abuse or reject with a reason. Preserve a private action log. Limit submissions by account and entry. Publish only approved text without personal details.
- For each candidate an account may support, oppose or clear its reaction. Supporting several alternatives is allowed. Use explicit desired states so repeated delivery cannot toggle a vote. Keep totals independent. Never infer a winner from the sum of overlapping audiences.
- Changing a badge from Community to Fan Translation preserves the candidate and history. A materially different spelling gets a new candidate. Keep retired candidates visible in history. Record timestamps and distinct participants separately from total reactions.

## Formal choice when a decision is needed

A maintainer can freeze a shortlist and publish the rule, quorum, opening and closing times in UTC, tie handling and source revision before opening. Recommended default is one replaceable choice per account per round. Show candidate reactions separately. A tie or missed quorum leaves the current spelling in place pending review. Any material shortlist change requires a new round. Preserve the previous result.

After closing, publish aggregate counts, the reasoning and any departure from the result. Distinguish “Selected for audit”, “Approved for source change” and “Published”. The maintainer can also document clear consensus without a new round, with evidence. Only the recorded decision starts a local audit.

## One Discord application

Proposed slash commands, all in English. Use Discord application interactions over HTTPS and interactive components. Web and Discord share the same candidate IDs, service and round IDs.

| Command | Behavior |
|---|---|
| <code>/glossary query:ヴルム</code> | Show JP, current EN, verified Global if available, definitions or notes, portrait if permitted, source revision and portal link. Offer a selector on ambiguity. |
| <code>/poll show entry:1006</code> | Show candidate totals and support, oppose and clear controls. When a formal round is open, show a separate single-choice selector and closing time. |
| <code>/poll open entry:1006</code> | Authorized moderator previews a prepared shortlist and rules, then confirms publication. |
| <code>/poll close round:42</code> | Authorized moderator confirms closure with reason. Keep final totals accessible. |
| <code>/suggest entry:1006</code> | Open a spelling and reason modal. Use the same duplicate detection and moderation queue as the web. |

Use domain-qualified IDs internally. Public poll cards link back to the entry. Confirm personal actions privately. Re-read current state on each interaction. A stale card must never accept a closed ballot. Paginate long candidate lists. Avoid a separate native Discord poll with an independent tally.

**Parity example** · An account supports Wurm on the site. The same account selects support on Discord. The total still increases by one overall. Switching to oppose removes that support. Voting in a formal round changes only its ballot. Replaying the Discord delivery after a later web action must leave the newer state intact.

See [application commands](https://docs.discord.com/developers/interactions/application-commands), [interaction handling](https://docs.discord.com/developers/interactions/receiving-and-responding) and [OAuth2](https://docs.discord.com/developers/topics/oauth2).
