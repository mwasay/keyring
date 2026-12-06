# Keyring index

The catalog behind [mowasay.com/keyring](https://www.mowasay.com/keyring/): security and identity Agent Skills, installed straight from their authors' GitHub repos. No skill code is copied here.

## Files

- `index.json`: the catalog. Hand-edited fields: `id`, `repo`, `path`, `category`, `source`, `added`, `reviewed`, `hidden`, `blurb`. The daily job owns `meta` and `missing`.
- `scripts/discover.mjs`: daily job. Refreshes every entry (description, stars, license, last commit, file list, permission flags) and adds up to 15 new relevant skills found by GitHub search.
- `skills/keyring/SKILL.md`: an installer skill. Install it once and ask your agent for any Keyring skill.

## Rules the job keeps

- Additive only. Entries are never deleted; the job refuses to write a smaller index.
- A skill that disappears upstream keeps its last data and gets a `missing` note.
- Offensive skills (`attacking-*`, `exploiting-*`, phishing) and archived repos are skipped.

## Curating

- Hide a skill: set `"hidden": true`. It stays in the file.
- Mark one you have read: set `"reviewed": true`. The site shows a Reviewed badge.
- Add one by hand: append `{ "id": "owner/repo/path", "repo": "owner/repo", "path": "path", "category": "identity", "source": "curated", "added": "YYYY-MM-DD", "reviewed": false }`.

Categories: identity, zero-trust, appsec, threat-modeling, secrets, cloud-security, incident-response, compliance, supply-chain.

Run the job now: Actions tab, "Daily skill discovery", Run workflow.
