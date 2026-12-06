---
name: keyring
description: Find and install security and identity skills from the Keyring catalog at mowasay.com. Use when the user asks for a skill for Entra ID, OAuth, zero trust, threat modeling, secure code review, secrets, compliance or incident response, or says "install a skill from Keyring".
license: MIT
---

# Keyring installer

Keyring is a curated catalog of Agent Skills for security and identity work. Every skill lives in its author's GitHub repo; the catalog only points at it.

## Steps

1. Fetch the catalog: `https://www.mowasay.com/wp-json/keyring/v1/skills`. Each entry has `repo`, `path`, `category`, `source` (`curated` or `discovered`), `reviewed`, and `meta` with `name`, `description`, `sha`, `updated`, `files` and `flags`.
2. Match the user's need against `meta.name`, `meta.description` and `category`. Skip entries with `hidden: true` or `missing`.
3. Show the user up to five matches. For each, list: name, repo, one-line description, whether it is curated or discovered, and what its flags say:
   - `shell`: may run commands
   - `writes`: may edit files
   - `scripts`: ships executable scripts
   - `network`: reaches the internet
   - `review`: contains patterns worth reading first
4. Ask which to install. Never install without a yes. If a chosen skill has `review: true`, open its SKILL.md on GitHub and summarize the flagged part before installing.
5. Install pinned to the scanned commit, with the agent ID for the agent you are running in:
   - `npx skills add <repo>@<sha> --skill <name> -a <agent-id> -g -y`
   - or, if `gh` is available: `gh skill install <repo> <path> --agent <agent-id> --scope user --pin <sha>` (add `--allow-hidden-dirs` when the path contains a folder starting with a dot)
   - Agent IDs: `claude-code`, `codex`, `github-copilot`, `cursor`, `gemini-cli`, `opencode`, `windsurf`, `goose`, `amp`, `kiro-cli`, `cline`, `roo`.
6. Tell the user what was installed, where, and the commit it is pinned to. Suggest restarting the agent session so the new skill loads.
