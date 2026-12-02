// Caption timing shared by the film (burn-in) and the .srt writer, so the two can never disagree.
// A beat's captions split its length evenly (after an optional caption_delay); each card enters 6 frames in and leaves 12 frames early.
export function captionCues(timeline, copy) {
  const cues = [];
  for (const b of timeline.beats) {
    const keys = b.captions ?? [], delay = b.caption_delay ?? 0, seg = (b.out - b.in - delay) / keys.length; // delay: title card holds the first frames
    keys.forEach((key, i) => {
      const start = Math.round(b.in + delay + i * seg);
      cues.push({ key, text: copy.captions[key], in: start + 6, out: Math.round(start + seg) - 12 });
    });
  }
  return cues;
}

// Greedy wrap at a character budget; shared so the srt breaks lines where the burn-in does.
export function wrapChars(text, max) {
  const lines = [''];
  for (const w of text.split(/\s+/)) {
    const cand = (lines[lines.length - 1] + ' ' + w).trim();
    if (cand.length <= max) lines[lines.length - 1] = cand; else lines.push(w);
  }
  return lines;
}
