/**
 * Search-result description for a lesson, taken from the lesson's own opening.
 * Every lesson used to share one boilerplate description, so Google ignored it
 * and wrote its own (often mangled) snippet. The opening sentences are unique
 * and already written as a plain-English hook.
 */
export const LESSON_DESCRIPTION_MAX = 160;
const LESSON_DESCRIPTION_MIN = 110;

export function lessonDescription(body: string, max = LESSON_DESCRIPTION_MAX): string {
  const firstPara = body.split(/\n\s*\n/)[0].replace(/\s+/g, " ").trim();
  const sentences = firstPara.match(/[^.!?]+[.!?]+(?=\s|$)|[^.!?]+$/g) ?? [firstPara];

  let out = "";
  for (const raw of sentences) {
    const s = raw.trim();
    const next = out ? `${out} ${s}` : s;
    if (next.length > max) break;
    out = next;
  }
  // Whole sentences when they say enough; otherwise run on into the next
  // sentence and cut at a word boundary ("Revenue is only the starting point."
  // alone is too thin to earn a click).
  if (out.length >= LESSON_DESCRIPTION_MIN || out.length === firstPara.length) return out;

  const cut = firstPara.slice(0, max - 1);
  const atWord = cut.slice(0, cut.lastIndexOf(" ")).replace(/[\s,;:—–-]+$/, "");
  return `${atWord}…`;
}
