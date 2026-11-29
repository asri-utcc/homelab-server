# AI agent instructions (backup copy)

`AGENTS.md` here is a backup of the live global instructions at `/home/dev/projects/AGENTS.md`
(`~/.claude/CLAUDE.md` and `/home/dev/projects/CLAUDE.md` are symlinks to it).

It lives under `configs/ai/` on purpose: Claude Code / Antigravity auto-load `CLAUDE.md` / `AGENTS.md`
from the working directory, so a copy at the repo root made every agent working inside this repo
load the same ~15 KB of instructions twice (2026-11-30 router cost review).
Sync: `cp -p /home/dev/projects/AGENTS.md configs/ai/AGENTS.md`
