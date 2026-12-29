import type { CompileOutcome } from "./jobpilot-types.ts";
import { renderTailoredLatex, type TailoredDraft } from "./jobpilot-tailor.ts";
import { verifiedPdf } from "./jobpilot-policy.ts";

// Search for the smallest prefix of optional items to omit. Only the actual
// parsed PDF can pass. Unknown counts and compile errors stop the search.
export async function fitOnePage(
  draft: TailoredDraft, compile: (source: string) => Promise<CompileOutcome>, alreadyDropped: string[] = [],
) {
  const candidates = draft.optionalDrops.map(item => item.id).filter(id => !alreadyDropped.includes(id));
  const first = { source: draft.latex, dropped: alreadyDropped, proof: await compile(draft.latex) };
  if (!first.proof.ok || !first.proof.pageCountKnown || first.proof.pages <= 1) return first;
  let best = first;
  let left = 1;
  let right = candidates.length;
  while (left <= right) {
    const count = Math.floor((left + right) / 2);
    const dropped = [...alreadyDropped, ...candidates.slice(0, count)];
    const source = renderTailoredLatex(draft, dropped, draft.paper);
    const proof = await compile(source);
    if (verifiedPdf(proof)) {
      best = { source, dropped, proof };
      right = count - 1;
    } else if (proof.ok && proof.pageCountKnown && proof.pages > 1) {
      left = count + 1;
    } else return { ...first, proof };
  }
  return best;
}
