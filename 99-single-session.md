We are on a deadline, so run the whole film in one session, but keep the gates. Read `CLAUDE.md`,
`docs/00-brief.md` and `.claude/skills/motion-language/SKILL.md` first. The product repo is
read-only to us. Defaults: 16:9, 1920×1080, 30 fps, mute-first, no VO.

Deliver, in this order, without asking me between steps unless a gate says so:

**1. Skeleton and guards (no scenes).** Layout, `render.mjs` with the frame-dump contract, local
fonts, `npm run qc`, `scripts/lint-copy.mjs`, `scripts/check-determinism.sh`. Prove determinism on
120 placeholder frames. If it does not pass, stop and report — do not move on, because everything
after this is built on sand.

**2. The four moments, as full-length beats.** M1 0:00–0:08, M2 0:38–0:50, M3 for its three uses
(1:05 and 1:30 reuse the same camera and geometry, only the denial clause changes), M4 1:30–1:40.
Linear machines, 4-frame denial stop, one thing moving at a time, strings from locked copy only.
Render each to `out/frames/`, check determinism per range, check 50 % legibility.

**3. Capture ingest.** Take whatever is in `capture/`, build the eight manifests, and cut the
captured beats from them. For every missing shot, write me the exact recording instruction and leave
a black placeholder of the right length with `PLACEHOLDER <shot id>` in mono — do not mock the
product, do not re-enact it, do not draw an interface.

**4. Assembly.** Cut to exactly 3300 frames, captions burned in from locked copy, silent master plus
a captions-free master, `.srt`, `MANIFEST.sha256`. If the whole thing runs long, apply the cut order
in `CLAUDE.md`: drop M1, then the close's typography, then the revoke's motion, then M2. Never drop a
denial or the agent-work beat.

**5. Gate.** Run `/qc`: lint, determinism, duration in frames, legibility, the honesty-editor's
audit, and `docs/QC.md`. Then tell me, in one sentence each: is the track obvious, is the problem
obvious, is Claude's contribution obvious. If any is no, name the beat and stop — do not fix it
silently.

Two standing rules while you work: when you are about to do something not written in `CLAUDE.md`,
say it in one line and wait; and never report a check as passing without pasting its output.
