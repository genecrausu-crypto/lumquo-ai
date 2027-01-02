export type GameModSource = {
  id: string;
  name: string;
  url: string;
  label: string;
  description: string;
  access: "manual";
  requiresAuthorReview: true;
};

export const GAME_MOD_SOURCES = [
  {
    id: "official-community-forums",
    name: "Official 7 Days to Die community forums",
    url: "https://community.thefunpimps.com/",
    label: "Official community",
    description: "Developer-hosted community forum. Find the modding area and follow each author's original post and usage terms.",
    access: "manual",
    requiresAuthorReview: true,
  },
  {
    id: "nexus-mods-7dtd",
    name: "Nexus Mods · 7 Days to Die",
    url: "https://www.nexusmods.com/7daystodie",
    label: "Community catalogue",
    description: "Third-party mod hosting with manual downloads. Check the file version, requirements, author notes and permissions on each mod page.",
    access: "manual",
    requiresAuthorReview: true,
  },
  {
    id: "seven-days-to-die-mods",
    name: "7DaysToDieMods.com",
    url: "https://7daystodiemods.com/",
    label: "Community directory",
    description: "Independent community mod directory. Follow the download instructions and verify the original author, game version and terms before installing.",
    access: "manual",
    requiresAuthorReview: true,
  },
] as const satisfies readonly GameModSource[];

export function getGameModSources(): GameModSource[] {
  return [...GAME_MOD_SOURCES];
}
