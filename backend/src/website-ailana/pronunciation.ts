// Pronunciation overrides applied to text right before TTS; transcripts keep the original spelling.
// Uses Cartesia sonic-3 inline IPA: <<…>> with |-separated phonemes, no length marks,
// and ˈ as its own element before the stressed syllable.
const RESPELLINGS: Array<[RegExp, string]> = [
  // CUSO is spoken as "Kuso"; title case so the TTS reads a word, not letters
  [/\bCUSO's\b/gi, "Kuso's"],
  [/\bCUSOs\b/gi, 'Kusos'],
  [/\bCUSO\b/gi, 'Kuso'],
  // concierge = "kahn-see-AIRZH" /ˌkɑn.siˈɛɹʒ/
  [/\bconcierges\b/gi, '<<ˌ|k|ɑ|n|s|i|ˈ|ɛ|ɹ|ʒ|ɪ|z>>'],
  [/\bconcierge\b/gi, '<<ˌ|k|ɑ|n|s|i|ˈ|ɛ|ɹ|ʒ>>'],
];

export function applyTtsPronunciations(text: string): string {
  return RESPELLINGS.reduce((out, [pattern, spoken]) => out.replace(pattern, spoken), text);
}

// Streaming LLM output can split a word across chunks ("CU" + "SOs"), so hold back
// the trailing partial word until the next whitespace or end of stream.
export function pronunciationTransform(): TransformStream<string, string> {
  let pending = '';
  return new TransformStream<string, string>({
    transform(chunk, controller) {
      pending += chunk;
      const cut = Math.max(pending.lastIndexOf(' '), pending.lastIndexOf('\n'));
      if (cut === -1) return;
      controller.enqueue(applyTtsPronunciations(pending.slice(0, cut + 1)));
      pending = pending.slice(cut + 1);
    },
    flush(controller) {
      if (pending) controller.enqueue(applyTtsPronunciations(pending));
    },
  });
}
