# CLAUDE.md — Writ demo video (Breakthrough submission)

## The deliverable
One video: **1:50, hard cap 2:00**, 1920×1080, 30 fps, mute-first with burned-in captions.
Shipped as a captions-free master, a captioned master, an `.srt`, and a checksum manifest.
Nothing else in this repo is a deliverable. Probes and drafts are scaffolding.

## Scope fence
This repo is the video. The organizers' product repo (real Claude agent, real Ed25519 signing,
two independently verifying local services) is **read-only from here**. Read it for real reason
strings, real headers and real UI copy. Never edit it, never commit to it, never copy build code
in to "fix" something. If a shot needs a change in the product, say so and stop.

## The product, in one breath
Writ (codename `leash`). A sentence of intent goes in ("triage this week's support inbox, reply
only to customers on this domain, max ten replies, one per customer"). Claude compiles it into a
policy with a closed schema: action, resource, per-subject cap, total cap, expiry. The user signs
it with an Ed25519 key. Every tool call the agent makes carries that mandate; the **receiving
service** verifies the signature with only the public key, checks the call against scope, and
allows or denies. Every decision emits a signed, hash-chained receipt, verifiable offline.

The load-bearing idea, and the reason the video exists: **enforcement happens in the service being
called, not in the model.** No LLM is consulted to decide allow or deny. A prompt injection can
fool the agent; it cannot fool a signature check.

## The three things that must land (in this order of screen time)
1. **The agent works.** Breakthrough is scored on agentic depth. The agent-does-the-job beat gets
   the longest single stretch in the film and must look like real work, not a spinner.
2. **The problem.** Coarse OAuth scope has no intent, no amount, no expiry.
3. **Claude's contribution.** Intent → closed-schema policy → signed mandate → service-side check.

## Honesty fence
A beat that breaks one of these fails, however good it looks. No exceptions, no "it reads better".

- **Never claim compatibility with Cloudflare, Akamai, Kasada or DataDome.** The honest sentence is
  "RFC 9421-compatible signature format". Those edges validate signatures and know nothing about
  mandate semantics. A judge kills that claim in one question.
- **Never say "implements RAR" or "RAR-compliant".** It is *RAR-shaped*: it reuses the JSON shape of
  RFC 9396 `authorization_details` inside a signed object.
- **No undated 2026 market facts** (funding rounds, acquisitions, patent filings). If a date claim
  appears on screen, a link appears beside it. If you do not have the link, the claim is cut.
- **It is not a new protocol.** Ed25519 over an RFC 9421 subset, with a server-side nonce store.
  Frame it as "standard format, honestly bounded". Never "we invented".
- **No numbers that were not measured in this run.** No percentages, dollar figures, customer
  counts, latency benchmarks, or "10× faster".
- **Never invent a machine string.** Every header, digest, reason string and hash on screen is
  copied from real output. If you cannot paste it from a run, it does not go on screen.
- **No fabricated application UI.** App surfaces are screen capture of the real services. The trap
  here is building a beautiful fake Writ console in 3D. Do not.
- If a run falls back to the naive-agent path, that is disclosed in **one** voiceover line. It is
  not hidden, and it is not a toggle on screen.

`scripts/lint-copy.mjs` enforces the mechanical part of this. The honesty-editor agent enforces the
rest and holds a veto.

## Copy is locked
All on-screen strings, captions and VO lines come from `copy/locked-copy.json`. To change one,
the commit message starts with `COPY:` and names the reason. Never paraphrase locked copy inside a
scene file; read it from the JSON at build time so the scene cannot drift from the words.

## Visual identity
| Role | Hex | Use |
|---|---|---|
| Ink | `#0F1417` | Background of the whole film |
| Paper | `#F7F7F4` | Inverted content beats, the policy table |
| Allow | `#14E07A` | verified, signed, ALLOW — on dark only |
| Deny | `#FF4A3D` | DENY, tampering, the break |
| Muted | `#93A0A4` | secondary labels, inactive edges |

Two accents only, and they are **semantic**: green means a signature held, red means it did not.
Never decorative, never both in one frame except at the exact moment of transition. The credibility
of the film rests on colour meaning state, so no colour may be used for emphasis.

Type: a neutral grotesque for headlines, tracking tighter than default (`-0.02em`), set large.
Machine strings — headers, digests, hashes, reason strings, node labels — in **monospace,
lowercase, same optical size as body copy**. Those moments must look like a terminal, not a
screenshot. Never small caps, never letter-spaced mono.

Layout: 1920×1080, safe margins 120 px left/right, 96 px top/bottom. Nothing crosses the margins.

## Motion rule — one rule, applied every time
**Machines move continuously; denials stop dead.**

- Machine motion is **linear**, constant velocity, no ease-in. The agent never accelerates.
- A denial is the only hard stop: the moving element halts in **4 frames**, no easing, no overshoot,
  no settle, no screen shake, no particle burst. The colour flips on the first stopped frame.
- Human beats (typing, the hand on the signature) may ease: `cubic-bezier(0.16, 1, 0.3, 1)`, 12 frames.
- One thing moves at a time per scene, except while a denial is landing.
- Camera: locked orthographic feel. Translate on X only. No rotation, no dolly, no zoom past 1.06.
  If a shot needs a camera move to be interesting, the shot is wrong.

Where motion graphics are allowed — exactly four moments, everything else is capture:
M1 coarse scope vs signed policy · M2 the signature base string assembling · M3 the two-service
topology with the denial travelling back · M4 the receipt hash chain breaking.

## Determinism contract
The render must reproduce frame for frame.

- Renderer entrypoint: `node render.mjs --frames <in>-<out> --out <dir>`, writing `%05d.png`.
  No other signature. Assembly and checks assume it.
- All animation derives from `frameIndex / fps`. No `Date.now`, no `performance.now`, no
  `Math.random` anywhere under `motion/` (lint enforces it).
- Randomness only through a seeded PRNG (mulberry32) seeded from `timeline.json` per moment.
- Fonts are local files committed to the repo. No network font loading, ever.
- Textures are generated at build time, not fetched.
- Two renders of the same frame range must produce identical SHA-256 per frame. That check is
  `scripts/check-determinism.sh` and it runs before any beat is called done.
- Capture beats are cut from real recorded files. They are never re-rendered, never upscaled past
  100 %, never "cleaned up" with generative tools.

## Legibility floor
The judge watches at 960 px wide, sound off, possibly on a phone.

- Monospace minimum 30 px at 1080p. Headlines 72 px minimum.
- Any mono string longer than 46 characters is split across two lines or cut. Do not shrink type.
- Maximum one new string per second of screen time.
- Every beat gets checked at 50 % scale before it is accepted: if it is not readable, it is cut.

## Audio
Mute-first: the film must work with the sound off, so captions carry the argument, not the mood.

- Captions: bottom-centre, 34 px, 2 lines max, 42 characters per line, paper on a 60 % ink plate,
  no per-word pop-in.
- Music is a bed, not a narrator: no swell on a denial. Silence is the better denial sound.
- Targets if there is a mix: −16 LUFS integrated, −1 dBTP.
- A scratch VO is optional and comes after the picture is locked, never before.

## Beat sheet (locked timing — 3300 frames at 30 fps)
| In | Out | Frames | Beat | Kind |
|---|---|---|---|---|
| 0:00 | 0:08 | 0000–0240 | Cold open: the problem in one line; the intent sentence typed live | M1 under / S1 capture |
| 0:08 | 0:20 | 0240–0600 | Claude compiles it. Constraint table appears, flags one ambiguity, human edits one field | S2 capture |
| 0:20 | 0:38 | 0600–1140 | The agent works alone: 12 tickets, CRM lookups, drafts | S3 capture |
| 0:38 | 0:50 | 1140–1500 | Review and sign | M2 |
| 0:50 | 1:05 | 1500–1950 | Blatant injection → DENY at the email service | M3 / S5 capture |
| 1:05 | 1:18 | 1950–2340 | Subtle injection → DENY at the CRM | M3 (same camera) / S6 capture |
| 1:18 | 1:30 | 2340–2700 | Revoke is pushed; the same call now denies | M3 geometry / S7 capture |
| 1:30 | 1:40 | 2700–3000 | One byte of a receipt is tampered; offline verify fails at that receipt | M4 / S8 capture |
| 1:40 | 1:50 | 3000–3300 | Close: the pitch line, then what Claude Code built | Type card |

Order is not negotiable: **agent work first, proof second.** A cut whose first minute is signature
verification reads as infrastructure with a token agent attached.

Continuity requirement: the agent-work beat must put at least one green ALLOW on screen, so the
revoke at 1:18 has something to flip. Without that, the kill switch is a colour change with no stakes.

## Repo layout
```
CLAUDE.md
docs/00-brief.md          original handoff, verbatim, for provenance
copy/locked-copy.json     every word that appears on screen
timeline.json             the single source of truth for what is on screen when
motion/m1..m4/            the four authored moments
capture/                  real screen recordings + the ingest manifests
audio/                    VO scratch, bed, mix
out/                      renders, masters, srt, MANIFEST.sha256
scripts/                  lint-copy.mjs, check-determinism.sh, legibility.mjs
render.mjs                frame dumper (contract above)
```

`timeline.json` is authoritative. If the cut and the JSON disagree, the JSON is the film and the
cut is stale:
```json
{ "fps": 30, "duration_frames": 3300, "width": 1920, "height": 1080, "seed": 20261202,
  "beats": [ { "id": "b5", "in": 1500, "out": 1950, "kind": "split",
               "motion": "m3", "params": { "denial": "email_domain" },
               "capture": "s5_email_deny", "captions": ["key:cap_b5_1"] } ] }
```
Beats must tile 0→3300 exactly: no gaps, no overlaps.

## Working agreement
- Before writing code for a beat, state in one sentence what moves, what stops, and why. Then build.
- One beat or one moment per commit. Commit message: `beat: b5 m3 email denial` / `copy: …` / `fix: …`.
- Anything longer than 30 minutes of work gets a short plan first, and the plan names its own
  acceptance check.
- Never call a beat done without running `npm run qc` and pasting the output.
- If you are about to do something not in this file, say so in one line and wait.
- Stop and ask if: the copy needs a new word, a claim has no source, a shot needs the product repo,
  or the duration drifts.

## Definition of done
- Master is exactly 3300 frames, 1920×1080, 30 fps, h.264, yuv420p, faststart.
- `scripts/check-determinism.sh` passes on two consecutive renders.
- `node scripts/lint-copy.mjs` passes with zero warnings.
- Every beat is legible at 50 % scale.
- `docs/QC.md` is filled in with the one-line answers, including the three questions a judge is
  most likely to ask and the answer the film gives.
- `out/MANIFEST.sha256` covers master, captions master, srt, and every source frame directory.

## If the clock runs out (cut order)
Sacrifice in this order, never the other way round: M1 → the close card's typography → the revoke
beat's motion (fall back to capture) → M2 to a still with the base string pre-built. **Never** cut:
the agent-work beat, either denial, or the tamper. A 95-second film with both denials and real agent
work beats a 110-second film with one denial.
