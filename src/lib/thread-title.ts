const STOP_WORDS = new Set([
  "a",
  "an",
  "and",
  "are",
  "as",
  "at",
  "be",
  "but",
  "by",
  "can",
  "could",
  "do",
  "for",
  "from",
  "how",
  "i",
  "in",
  "is",
  "it",
  "me",
  "my",
  "of",
  "on",
  "or",
  "please",
  "should",
  "that",
  "the",
  "this",
  "to",
  "was",
  "what",
  "when",
  "where",
  "which",
  "who",
  "why",
  "will",
  "with",
  "would",
  "you",
  "your",
]);

export function deriveThreadTitle(input: string) {
  const words = input
    .replace(/[^\p{L}\p{N}\s-]/gu, " ")
    .split(/\s+/)
    .filter(Boolean);

  const keywords = words.filter((word) => !STOP_WORDS.has(word.toLowerCase()));
  const selected = (keywords.length >= 3 ? keywords : words).slice(0, 6);
  const title = selected.map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(" ");

  return title.slice(0, 56) || "New conversation";
}
