Read `CLAUDE.md` in full before you do anything else, then `docs/00-brief.md`, then
`.claude/skills/motion-language/SKILL.md`. This repository exists to produce one 1:50 demo video for
a hackathon submission and nothing else. The product it demonstrates is built elsewhere and is
read-only to us: read that repo for real strings and real UI, never edit it, never commit to it.

What we are making: a dark, terminal-feeling film about Writ, where a sentence of intent becomes a
policy a human signs, and the service being called enforces it without asking a model. Nine beats,
3300 frames at 30 fps. Four of those beats are authored motion graphics; the rest is screen capture
of the real thing. Mute-first, captions burned in, because it will be watched with the sound off.

Defaults I am choosing unless you tell me otherwise: 16:9 at 1920×1080, no voiceover. If you want
9:16, or a scratch VO, say so now and change `timeline.json` accordingly — do not build both.

## What I want from this first session

Phase 0 only. Scaffold the repo, wire the guards, and prove the renderer is deterministic on a
throwaway frame. Do not author a scene yet.

1. Create the layout in `CLAUDE.md`: `docs/`, `copy/`, `motion/m1`…`m4`, `capture/`, `audio/`,
   `out/`, `scripts/`, and `render.mjs` implementing exactly
   `node render.mjs --frames <in>-<out> --out <dir>` writing `%05d.png` at 1920×1080.
2. Toolchain: Vite + three + headless Chrome, local fonts committed as files, nothing fetched at
   render time. `npm run qc` runs the copy lint, a 120-frame determinism check, and the duration
   assertion against `timeline.json`.
3. Guards that actually run: `scripts/lint-copy.mjs` fails on any banned claim and on any gap or
   overlap in the beat tiling; `scripts/check-determinism.sh` renders a range twice and diffs
   per-frame hashes. Both must pass on a placeholder frame before you continue.
4. One probe: render frames 0000–0119 of M1 at draft quality, and show me two consecutive renders
   that are byte-identical.
5. Stop. Report the file tree, the exact commands, the determinism output, and the one thing about
   this setup you are least confident in.

## Rules that are not negotiable

- No application UI is ever drawn. App surfaces are screen capture. A beautiful fake console is the
  worst possible outcome for this project.
- No string is typed into a scene file. Every word on screen reads from `copy/locked-copy.json`.
- No machine string is invented. Headers, digests, hashes and reason strings come from real output,
  pasted in.
- The honesty fence in `CLAUDE.md` is enforced by you, not only by the lint. If a beat would be
  stronger with a claim we do not have, the beat loses.
- Machine motion is linear; a denial stops in 4 frames with no easing. One motion rule for the whole
  film.
- If you think the beat sheet should change, say so and stop. Do not edit `timeline.json` to suit
  the code.

Work in the order above. Report concisely — file tree, commands, results, one open risk.
