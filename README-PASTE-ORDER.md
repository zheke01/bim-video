# Writ demo video — Claude Code kit

Everything you paste into Claude Code to make the 1:50 film, already written. You do not need to
re-explain the product, the honesty limits or the palette in chat: they live in files the agent reads
every session.

## What is in here

| Path | What it is |
|---|---|
| `CLAUDE.md` | The project constitution: scope fence, honesty fence, palette, beat sheet in frames, motion rule, determinism contract, cut order |
| `copy/locked-copy.json` | Every string allowed on screen, plus captions and the VO word budget |
| `timeline.json` | The nine beats tiled 0–3300 frames; the single source of truth for the cut |
| `.claude/agents/motion-director.md` | Owns the four authored moments and the one motion rule |
| `.claude/agents/render-engineer.md` | Determinism, frame dumper, muxing, legibility, manifest |
| `.claude/agents/capture-editor.md` | The eight real screen recordings and their honesty |
| `.claude/agents/honesty-editor.md` | Audits every string against the do-not-claim fence; holds a veto |
| `.claude/agents/sound-captions.md` | Mute-first captions, optional scratch VO, mix |
| `.claude/skills/motion-language/` | Timing tokens, denial choreography, composition rules, checklist |
| `.claude/commands/` | `/kickoff` `/probe` `/capture` `/assemble` `/qc` |
| `.claude/settings.json` | Permissions plus a lint hook on every file write |
| `scripts/lint-copy.mjs` | Banned-claim scanner, caption limits, beat-tiling check (passes as shipped) |
| `scripts/check-determinism.sh` | Renders a range twice and diffs per-frame hashes |
| `prompts/01-start-here.md` | The first message to paste |
| `prompts/02-review-probes.md` | The second, once you have watched the probes |
| `prompts/99-single-session.md` | One-shot version for when the clock is short |
| `docs/00-brief.md` | Slot for your original handoff, verbatim, as provenance |

## Setup, once

```
mkdir writ-demo && cd writ-demo && git init
```

Copy in `CLAUDE.md`, `copy/`, `timeline.json`, `scripts/`, `docs/`, and the whole hidden `.claude/`
folder. Paste the original handoff into `docs/00-brief.md`. Then run `claude` in that directory.

## The sequence

| Step | You type | Gate before moving on |
|---|---|---|
| 1 | paste `prompts/01-start-here.md` | Two consecutive renders of frames 0–119 are byte-identical |
| 2 | `/probe all` | You have watched four clips at 50 % scale |
| 3 | paste `prompts/02-review-probes.md` with your notes | Recording list exists; you have the footage |
| 4 | `/capture ~/recordings` | All eight shots mapped, S3 shows a green ALLOW |
| 5 | `/assemble` | Exactly 3300 frames, both masters, `.srt`, manifest |
| 6 | `/qc` | Lint clean, determinism pass, honesty pass, legibility pass |

Short on time: `prompts/99-single-session.md` runs 1–6 in one pass with the gates still in place,
and `CLAUDE.md` carries the cut order for when the film runs long.

## Two decisions to make before step 1 finishes

Default is 16:9 at 1920×1080 with no voiceover, because the judge watches on a laptop and half the
audience will have the sound off. If you want 9:16, say so in your first message and change exactly
three things in `CLAUDE.md`: safe margins to 160 px, caption size to 40 px, and the M3 topology from
horizontal to vertical. Do not build both ratios from one file.

## How the honesty fence is enforced, in three layers

1. `scripts/lint-copy.mjs` fails the build on the mechanical cases: the four edge vendors, "implements
   RAR", a new-protocol claim, undated market facts, money figures, unmeasured multiples.
2. The `honesty-editor` subagent audits every string, caption and VO line against the fuller fence,
   and can veto a beat after it looks finished.
3. `CLAUDE.md` states the fence where every session reads it first, so a scene cannot drift because
   nobody remembered.

One line is deliberately blank: `claude_credit.value` in locked copy. The close card will not render
until you fill it with the parts of the build you can actually point to a commit for. The lint warns
while it is empty.

If your Claude Code version rejects `.claude/settings.json`, delete that one file and carry on —
nothing else in the kit depends on it.
