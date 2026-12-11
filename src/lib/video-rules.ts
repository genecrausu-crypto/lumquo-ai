import { getPlanConfig } from "@/lib/plans";

/** Looks for drawn videos; the ids match the looks in animated-draw.ts. */
export const VIDEO_STYLES = [
  {
    id: "storybook-3d",
    name: "Soft depth",
    description: "Figures cast soft shadows, for a little depth.",
  },
  {
    id: "illustrated",
    name: "Illustrated",
    description: "Outlined figures, like a drawn picture book.",
  },
  {
    id: "paper",
    name: "Paper",
    description: "A warm paper tint with gentle shadows.",
  },
  {
    id: "clay",
    name: "Clay",
    description: "Warm, earthy colors with a hand-made feel.",
  },
  {
    id: "motion",
    name: "Motion graphics",
    description: "Figures on clean round badges.",
  },
] as const;

export type VideoStyleId = (typeof VIDEO_STYLES)[number]["id"];
export const VIDEO_STYLE_IDS = VIDEO_STYLES.map((style) => style.id) as [
  VideoStyleId,
  ...VideoStyleId[],
];
/** A plan's longest video is counted in 15-second parts, one scene each. */
export const SCENE_SECONDS = 15;
export const MAX_VIDEO_PROMPT_LENGTH = 600;

const BLOCKED = [
  {
    pattern:
      /\b(photo-?realistic|hyper-?realistic|realistic footage|real footage|deepfake|looks? real)\b/i,
    message: "Lumquo only makes stylized animation, not realistic footage.",
  },
  {
    pattern: /\b(nud(?:e|ity)|naked|nsfw|porn\w*|sex(?:ual\w*|ting)?|erotic\w*|xxx|fetish\w*|hentai|onlyfans|adult\s+(?:content|video\w*|film\w*)|18\s*\+|striptease)\b/i,
    message: "Lumquo can’t create sexual content.",
  },
  {
    pattern: /\b(gore|gory|beheading|dismember\w*|torture|suicide|self-harm)\b/i,
    message: "Lumquo can’t create graphic or harmful scenes.",
  },
];

/** Check all supplied text before truncating or parsing it, including scene headings. */
export function videoContentProblem(text: string): string | null {
  const normalized = text.normalize("NFKC").replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/p[\W_]*o[\W_]*r[\W_]*n/gi, "porn")
    .replace(/n[\W_]*s[\W_]*f[\W_]*w/gi, "nsfw");
  if (/18\s*\+|🔞/.test(normalized)) return "Lumquo can’t create sexual content.";
  return BLOCKED.find((rule) => rule.pattern.test(normalized))?.message ?? null;
}

/** Returns why an idea is not allowed, or null when it is fine. */
export function videoPromptProblem(prompt: string): string | null {
  const text = prompt.trim();
  if (text.length < 3) return "Write at least one scene: one sentence per line.";
  if (text.length > MAX_VIDEO_PROMPT_LENGTH)
    return `Keep your idea under ${MAX_VIDEO_PROMPT_LENGTH} characters.`;
  return videoContentProblem(text);
}

export function videosLeftToday(plan: string | null | undefined, usedToday: number) {
  return Math.max(0, getPlanConfig(plan).dailyVideoLimit - usedToday);
}
