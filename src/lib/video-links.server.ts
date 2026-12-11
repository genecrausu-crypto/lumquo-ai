import { z } from "zod";
import { approvedVideoLink, scamVideoProblem, type VideoLink } from "@/lib/video-links";
import { videoContentProblem } from "@/lib/video-rules";

const metadataSchema = z.object({ title: z.string().max(1000), author_name: z.string().max(500).optional() });

/** Fixed provider endpoints, no redirects, no HTML or embedded scripts from the result. */
export async function inspectVideoLink(link: VideoLink) {
  if (approvedVideoLink(link.url)?.url !== link.url) return { error: "That video link is not approved." };
  const endpoint = link.site === "youtube" ? "https://www.youtube.com/oembed" :
    link.site === "vimeo" ? "https://vimeo.com/api/oembed.json" : "https://www.tiktok.com/oembed";
  const url = new URL(endpoint);
  url.searchParams.set("url", link.url);
  url.searchParams.set("format", "json");
  try {
    const response = await fetch(url, { redirect: "error", headers: { Accept: "application/json" } });
    if (!response.ok || !response.body) return { error: "This video is unavailable, private or restricted. Lumquo won’t bypass those restrictions." };
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.length;
      if (size > 64_000) { await reader.cancel(); return { error: "This video’s details could not be checked safely." }; }
      chunks.push(part.value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
    const parsed = metadataSchema.safeParse(JSON.parse(new TextDecoder().decode(bytes)));
    if (!parsed.success) return { error: "This video’s details could not be checked safely." };
    const problem = videoContentProblem(`${parsed.data.title} ${parsed.data.author_name ?? ""}`);
    if (problem) return { error: "Lumquo does not open adult or harmful video content." };
    const scam = scamVideoProblem(`${parsed.data.title} ${parsed.data.author_name ?? ""}`);
    if (scam) return { error: scam };
    return { title: parsed.data.title, creator: parsed.data.author_name ?? "" };
  } catch { return { error: "This video could not be opened. Try another public video or upload your own clip." }; }
}