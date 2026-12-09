import { getPlanConfig } from "@/lib/plans";

export const VIDEO_STYLES = [
  {
    id: "storybook-3d",
    name: "Stylized 3D",
    description: "Rounded characters and miniature worlds, like an animated explainer.",
    look: "stylized 3D animation with simplified rounded characters, toy-like miniature sets, soft studio lighting and bold clean colors",
  },
  {
    id: "illustrated",
    name: "Illustrated",
    description: "Hand-drawn 2D scenes with gentle movement.",
    look: "hand-drawn 2D illustration animation with visible brush texture, flat shading and gentle parallax movement",
  },
  {
    id: "paper",
    name: "Paper cutout",
    description: "Layered paper shapes that move like a pop-up book.",
    look: "layered paper cutout animation with visible paper grain, soft drop shadows and pop-up book staging",
  },
  {
    id: "clay",
    name: "Clay",
    description: "Hand-made clay figures with a stop-motion feel.",
    look: "clay stop-motion animation with hand-sculpted figures, fingerprint texture and slightly stepped movement",
  },
  {
    id: "motion",
    name: "Motion graphics",
    description: "Clean shapes, icons and diagrams in motion.",
    look: "flat vector motion graphics with geometric shapes, simple icons, diagrams and smooth transitions",
  },
] as const;

export type VideoStyleId = (typeof VIDEO_STYLES)[number]["id"];
export const VIDEO_STYLE_IDS = VIDEO_STYLES.map((style) => style.id) as [
  VideoStyleId,
  ...VideoStyleId[],
];
/** Every video is a story made of 15-second scenes played one after another. */
export const SCENE_SECONDS = 15;
export const VIDEO_LENGTHS = [
  { seconds: 15, label: "15 sec" },
  { seconds: 30, label: "30 sec" },
  { seconds: 60, label: "1 min" },
  { seconds: 120, label: "2 min" },
  { seconds: 240, label: "4 min" },
  { seconds: 480, label: "8 min" },
] as const;
export const VIDEO_SECONDS = VIDEO_LENGTHS.map((length) => length.seconds) as number[];

export function sceneCountFor(seconds: number) {
  return Math.max(1, Math.round(seconds / SCENE_SECONDS));
}

export function isLengthAllowed(plan: string | null | undefined, seconds: number) {
  return VIDEO_SECONDS.includes(seconds) && seconds <= getPlanConfig(plan).maxVideoSeconds;
}
export const MAX_VIDEO_PROMPT_LENGTH = 600;

/** Rules sent with every video so results stay animated and safe. */
export const VIDEO_SYSTEM_RULES =
  "You create short animated videos. Every video must be clearly stylized animation and must never look like real camera footage or a photorealistic imitation of reality. Never depict real, identifiable people, celebrities or politicians. Never show sexual content, graphic violence or gore, self-harm, hateful imagery, or real brand logos. Do not add on-screen text, captions or watermarks.";

/** The video model accepts no separate rules, so they travel with every scene. */
export const VIDEO_SCENE_RULES =
  "Stylized animation only, never real camera footage. No real or identifiable people, no sexual content, no graphic violence, no brand logos, no on-screen text or captions.";

const BLOCKED = [
  {
    pattern:
      /\b(photo-?realistic|hyper-?realistic|realistic footage|real footage|deepfake|looks? real)\b/i,
    message:
      "Lumquo only makes stylized animation, not realistic footage. Describe the idea and pick an animation style.",
  },
  {
    pattern: /\b(nude|naked|nsfw|porn\w*|sex(ual)?|erotic)\b/i,
    message: "Lumquo can’t create sexual content.",
  },
  {
    pattern: /\b(gore|gory|beheading|dismember\w*|torture|suicide|self-harm)\b/i,
    message: "Lumquo can’t create graphic or harmful scenes.",
  },
];

/** Returns why an idea is not allowed, or null when it is fine. */
export function videoPromptProblem(prompt: string): string | null {
  const text = prompt.trim();
  if (text.length < 3) return "Describe the video you’d like to create.";
  if (text.length > MAX_VIDEO_PROMPT_LENGTH)
    return `Keep your idea under ${MAX_VIDEO_PROMPT_LENGTH} characters.`;
  return BLOCKED.find((rule) => rule.pattern.test(text))?.message ?? null;
}

export function videosLeftToday(plan: string | null | undefined, usedToday: number) {
  return Math.max(0, getPlanConfig(plan).dailyVideoLimit - usedToday);
}

export function styleLook(styleId: string) {
  return (VIDEO_STYLES.find((item) => item.id === styleId) ?? VIDEO_STYLES[0]).look;
}

export function buildScenePrompt(scene: string, styleId: string) {
  return `${scene.trim()}\n\nVisual style: ${styleLook(styleId)}. Clearly animated, not photorealistic. Fitting sound effects and gentle music.\n\nRules: ${VIDEO_SCENE_RULES}`;
}
