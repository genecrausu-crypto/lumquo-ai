export type VideoLink = { site: "youtube" | "vimeo" | "tiktok"; url: string };

export function scamVideoProblem(text: string) {
  return /\b(guaranteed\s+(?:profit|returns?)|double\s+your\s+money|send\s+(?:crypto|bitcoin).{0,40}get.{0,20}(?:back|double)|free\s+money\s+giveaway|phishing|steal\s+(?:passwords?|credentials?))\b/i.test(text)
    ? "Lumquo does not open videos promoting scams or credential theft." : null;
}

/** Exact approved hosts and canonical video paths only; never follow arbitrary URLs. */
export function approvedVideoLink(raw: string): VideoLink | null {
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
    const host = url.hostname.toLowerCase();
    if (["youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be"].includes(host)) {
      const id = host === "youtu.be" ? url.pathname.slice(1) :
        url.pathname === "/watch" ? url.searchParams.get("v") :
        /^\/(shorts|embed)\/[\w-]{11}$/.test(url.pathname) ? url.pathname.split("/")[2] : null;
      if (!id || !/^[\w-]{11}$/.test(id)) return null;
      return { site: "youtube", url: `https://www.youtube.com/watch?v=${id}` };
    }
    if (["vimeo.com", "www.vimeo.com", "player.vimeo.com"].includes(host)) {
      const match = url.pathname.match(/^\/(?:video\/)?(\d{1,12})\/?$/);
      return match ? { site: "vimeo", url: `https://vimeo.com/${match[1]}` } : null;
    }
    if (["tiktok.com", "www.tiktok.com"].includes(host) &&
      /^\/@[\w.-]+\/video\/\d{1,25}\/?$/.test(url.pathname))
      return { site: "tiktok", url: `https://www.tiktok.com${url.pathname.replace(/\/$/, "")}` };
    return null;
  } catch { return null; }
}

export function videoLinksIn(text: string): { links: VideoLink[]; error: string | null } {
  const urls = [...text.matchAll(/https?:\/\/[^\s<>"`]+/gi)].map((match) => match[0].replace(/[.,!?;)]+$/, ""));
  if (!urls.length) return { links: [], error: null };
  if (urls.length > 1) return { links: [], error: "Send one video link at a time." };
  const link = approvedVideoLink(urls[0]!);
  return link ? { links: [link], error: null } : {
    links: [], error: "For safety, Lumquo only opens public video links from YouTube, Vimeo and TikTok. Other sites and shortened redirect links are not opened.",
  };
}