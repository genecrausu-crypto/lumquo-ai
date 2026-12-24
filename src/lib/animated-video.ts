import { z } from "zod";
import { SCENE_SECONDS, videoContentProblem, videoPromptProblem } from "@/lib/video-rules";

/** New videos are always "animated" (drawn by the app); "ai" only marks clips made before AI video was removed. */
export type VideoKind = "ai" | "animated";

export const SETTINGS = [
  "sky",
  "night",
  "space",
  "ocean",
  "underwater",
  "forest",
  "mountains",
  "desert",
  "snow",
  "city",
  "room",
  "abstract",
] as const;
export type Setting = (typeof SETTINGS)[number];
export const MOTIONS = [
  "float",
  "bounce",
  "enter-left",
  "enter-right",
  "pulse",
  "rise",
  "fall",
  "spin",
  "still",
] as const;
export const EFFECTS = ["none", "snow", "rain", "stars", "bubbles", "sparks", "leaves"] as const;

export const MAX_NARRATION_LENGTH = 220;
export const MAX_SCRIPT_LENGTH = 12_000;
export const MAX_FIGURES = 3;

export const animatedSceneSchema = z.object({
  narration: z.string().min(1).max(MAX_NARRATION_LENGTH),
  heading: z.string().max(48),
  setting: z.enum(SETTINGS),
  effect: z.enum(EFFECTS),
  figures: z
    .array(z.object({ figure: z.string().min(1).max(16), motion: z.enum(MOTIONS) }))
    .max(MAX_FIGURES),
});
export type AnimatedScene = z.infer<typeof animatedSceneSchema>;

/** A drawn video may have as many scenes as the plan's longest video has 15-second parts. */
export function maxScenesFor(maxSeconds: number) {
  return Math.max(1, Math.floor(maxSeconds / SCENE_SECONDS));
}

/** Fixed scene timing keeps playback and saved duration within the plan's minute limit. */
export function sceneSeconds() {
  return SCENE_SECONDS;
}

const SETTING_WORDS: [RegExp, Setting][] = [
  [/\b(space|planet|galaxy|orbit|rocket|astronaut|universe|asteroid|alien)\w*/i, "space"],
  [/\b(underwater|deep sea|seabed|reef|coral|submarine)\w*/i, "underwater"],
  [/\b(ocean|sea|wave|beach|island|ship|boat|whale|orca|dolphin|shark)\w*/i, "ocean"],
  [/\b(snow|ice|frozen|freez|arctic|polar|winter|glacier|penguin|cold)\w*/i, "snow"],
  [/\b(desert|sand|dune|camel|cactus|pyramid|drought)\w*/i, "desert"],
  [/\b(forest|jungle|tree|wood|leaf|leaves|rainforest)\w*/i, "forest"],
  [/\b(mountain|volcano|hill|cliff|peak|valley)\w*/i, "mountains"],
  [/\b(city|town|street|building|skyscraper|traffic|car)\w*/i, "city"],
  [/\b(night|moon|midnight|dark|sleep|dream|star)\w*/i, "night"],
  [/\b(home|house|room|kitchen|school|office|lab|inside|indoor)\w*/i, "room"],
  [/\b(sky|cloud|fly|flying|bird|wind|air|plane|sun)\w*/i, "sky"],
];

const FIGURE_WORDS: [RegExp, string][] = [
  [/\b(orca|whale)s?\b/i, "🐋"],
  [/\bdolphins?\b/i, "🐬"],
  [/\bsharks?\b/i, "🦈"],
  [/\b(fish|fishes)\b/i, "🐟"],
  [/\boctopus\w*/i, "🐙"],
  [/\bpenguins?\b/i, "🐧"],
  [/\b(bird|birds|eagle|parrot)\b/i, "🐦"],
  [/\b(dog|dogs|puppy)\b/i, "🐕"],
  [/\b(cat|cats|kitten)\b/i, "🐈"],
  [/\b(lion|lions)\b/i, "🦁"],
  [/\b(tiger|tigers)\b/i, "🐅"],
  [/\b(bear|bears)\b/i, "🐻"],
  [/\belephants?\b/i, "🐘"],
  [/\b(horse|horses)\b/i, "🐎"],
  [/\b(monkey|ape|gorilla)s?\b/i, "🐒"],
  [/\b(bee|bees)\b/i, "🐝"],
  [/\bbutterfl\w*/i, "🦋"],
  [/\b(dinosaur|dinosaurs|t-rex)\b/i, "🦖"],
  [/\b(dragon|dragons)\b/i, "🐉"],
  [/\b(robot|robots|machine|ai)\b/i, "🤖"],
  [/\b(alien|aliens)\b/i, "👽"],
  [/\b(astronaut|astronauts)\b/i, "🧑‍🚀"],
  [/\b(spacecraft|spaceship|rocket|rockets|shuttle)\b/i, "🚀"],
  [/\b(satellite|space station)\b/i, "🛰️"],
  [/\b(comet|meteor|asteroid)\w*/i, "☄️"],
  [/\b(earth|world|globe|planet)\b/i, "🌍"],
  [/\bmoon\b/i, "🌙"],
  [/\b(sun|sunlight|solar)\b/i, "☀️"],
  [/\b(star|stars)\b/i, "⭐"],
  [/\b(fire|flame|burn\w*|heat|hot)\b/i, "🔥"],
  [/\b(ice|frozen|freez\w*|snow|cold)\b/i, "❄️"],
  [/\b(rain|storm|thunder)\w*/i, "⛈️"],
  [/\bvolcano\w*/i, "🌋"],
  [/\b(tree|trees|forest)\b/i, "🌳"],
  [/\b(flower|flowers|plant|plants)\b/i, "🌻"],
  [/\b(car|cars|traffic)\b/i, "🚗"],
  [/\b(ship|boat|boats|ships)\b/i, "⛵"],
  [/\b(plane|airplane|planes)\b/i, "✈️"],
  [/\b(house|home|homes)\b/i, "🏠"],
  [/\b(city|cities|skyscraper)\b/i, "🏙️"],
  [/\b(money|rich|dollar|price|cost)\w*/i, "💰"],
  [/\b(time|clock|year|years|hour|hours)\b/i, "⏳"],
  [/\b(idea|ideas|think|thought|brain|mind)\w*/i, "💡"],
  [/\b(heart|love|loves)\b/i, "❤️"],
  [/\b(food|eat|eats|eating|meal|hungry)\b/i, "🍎"],
  [/\b(water|drink|river|lake)\b/i, "💧"],
  [/\b(book|books|read|story|learn\w*)\b/i, "📖"],
  [/\b(music|song|sing\w*)\b/i, "🎵"],
  [/\b(science|scientist|experiment|chemical)\w*/i, "🔬"],
  [/\b(question|why|what if|how)\b/i, "❓"],
  [/\b(people|humans?|person|we|you|someone|family|kids?|children)\b/i, "🧑"],
];

const EFFECT_WORDS: [RegExp, AnimatedScene["effect"]][] = [
  [/\b(snow|blizzard|frozen|freez)\w*/i, "snow"],
  [/\b(rain|storm|flood)\w*/i, "rain"],
  [/\b(fire|spark|explo|lava|erupt|magic)\w*/i, "sparks"],
  [/\b(autumn|leaf|leaves|wind)\w*/i, "leaves"],
];

const PICTOGRAPH = /\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic}|\p{Emoji_Modifier})*/gu;

function pickSetting(text: string): Setting {
  return SETTING_WORDS.find(([pattern]) => pattern.test(text))?.[1] ?? "abstract";
}

function pickEffect(text: string, setting: Setting): AnimatedScene["effect"] {
  const found = EFFECT_WORDS.find(([pattern]) => pattern.test(text))?.[1];
  if (found) return found;
  if (setting === "underwater" || /\b(bubble|bubbles)\b/i.test(text)) return "bubbles";
  if (setting === "space" || setting === "night") return "stars";
  return "none";
}

function pickHeading(narration: string, supplied: string) {
  if (supplied) return supplied.replace(/\s+/g, " ").slice(0, 48);
  const words = narration
    .replace(/^(a|an|the)\s+/i, "")
    .replace(/[.!?].*$/, "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 4);
  const heading = words.map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(" ");
  return heading.slice(0, 48);
}

function pickMotion(text: string, position: number, index: number): typeof MOTIONS[number] {
  if (/\b(launch|board|enter|approach|arrive|rush|fly into)\w*/i.test(text)) return "enter-right";
  if (/\b(rise|rising|ascend|launch|climb|emerge|sunrise)\w*/i.test(text)) return "rise";
  if (/\b(fall|falling|descend|drop|sink)\w*/i.test(text)) return "fall";
  if (/\b(orbit|rotate|spin|circle|twirl)\w*/i.test(text)) return "spin";
  if (/\b(float|drift|glide|hover|fly|flying|soar)\w*/i.test(text)) return "float";
  if (/\b(glow|pulse|shine|brighten|twinkle)\w*/i.test(text)) return "pulse";
  return MOTIONS[(position + index * 2) % MOTIONS.length]!;
}

/**
 * Turns one script line into a scene. A line is the narration on its own, or
 * "narration | setting | figures | heading" for people who want to choose.
 */
export function parseSceneLine(line: string, position: number): AnimatedScene | null {
  const [first = "", ...rest] = line.split("|").map((part) => part.trim());
  const narration = first
    .replace(/^(scene\s*)?\d+\s*[.:)\-]\s*/i, "")
    .replace(/\s+/g, " ")
    .slice(0, MAX_NARRATION_LENGTH)
    .trim();
  if (narration.length < 3) return null;

  let setting: Setting | null = null;
  let figures: string[] = [];
  let heading = "";
  for (const part of rest) {
    const word = part.toLowerCase();
    const named = SETTINGS.find((item) => item === word);
    const icons = part.match(PICTOGRAPH);
    if (named) setting = named;
    else if (icons?.length) figures = icons;
    else if (part) heading = part;
  }
  setting ??= pickSetting(narration);
  if (!figures.length)
    figures = FIGURE_WORDS.flatMap(([pattern, figure]) => (pattern.test(narration) ? [figure] : []));
  if (!figures.length) figures = ["✨"];

  return {
    narration,
    heading: pickHeading(narration, heading),
    setting,
    effect: pickEffect(narration, setting),
    figures: [...new Set(figures)].slice(0, MAX_FIGURES).map((figure, index) => ({
      figure,
      // Match movement to the narration before falling back to a varied motion.
      motion: pickMotion(narration, position, index),
    })),
  };
}

/** One scene per non-empty line. */
export function parseScript(script: string): AnimatedScene[] {
  return script
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .flatMap((line, position) => parseSceneLine(line, position) ?? []);
}

/** Returns why a script cannot become a video, or null when it is fine. */
export function scriptProblem(script: string, maxScenes: number): string | null {
  if (script.length > MAX_SCRIPT_LENGTH) return "That script is too long. Shorten it a little.";
  const contentProblem = videoContentProblem(script);
  if (contentProblem) return contentProblem;
  const scenes = parseScript(script);
  if (!scenes.length) return "Write at least one scene: one sentence per line.";
  if (scenes.length > maxScenes)
    return `Your plan allows up to ${maxScenes} scenes per video. This script has ${scenes.length}.`;
  for (const scene of scenes) {
    const problem = videoPromptProblem(scene.narration);
    if (problem && scene.narration.length >= 3) return problem;
  }
  return null;
}

/** Reads scenes saved with a video, ignoring anything that is not a valid scene. */
export function storedScenes(value: unknown): AnimatedScene[] {
  const parsed = z.array(animatedSceneSchema).safeParse(value);
  return parsed.success ? parsed.data : [];
}
