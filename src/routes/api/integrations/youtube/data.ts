import { createFileRoute } from "@tanstack/react-router";
import { getYouTubeConnection, youtubeApi } from "@/lib/youtube-api.server";

type SearchResponse = {
  items?: Array<{
    id?: { videoId?: string };
    snippet?: {
      title?: string;
      description?: string;
      channelTitle?: string;
      channelId?: string;
      publishedAt?: string;
      thumbnails?: {
        medium?: { url?: string };
        high?: { url?: string };
      };
    };
  }>;
  pageInfo?: { totalResults?: number };
};

type ChannelResponse = {
  items?: Array<{
    id?: string;
    snippet?: {
      title?: string;
      description?: string;
      customUrl?: string;
      thumbnails?: { medium?: { url?: string } };
    };
    statistics?: {
      viewCount?: string;
      subscriberCount?: string;
      videoCount?: string;
      hiddenSubscriberCount?: boolean;
    };
    contentDetails?: { relatedPlaylists?: { uploads?: string } };
  }>;
};

type VideoResponse = {
  items?: Array<{
    id?: string;
    snippet?: {
      title?: string;
      description?: string;
      channelTitle?: string;
      channelId?: string;
      publishedAt?: string;
      thumbnails?: {
        medium?: { url?: string };
        high?: { url?: string };
      };
    };
    contentDetails?: { duration?: string };
    statistics?: {
      viewCount?: string;
      likeCount?: string;
      commentCount?: string;
    };
  }>;
};

export const Route = createFileRoute("/api/integrations/youtube/data")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          const url = new URL(request.url);
          const action = url.searchParams.get("action");
          const { credentials } = await getYouTubeConnection(request);

          if (action === "search") {
            const query = url.searchParams.get("q")?.trim() ?? "";
            if (query.length < 2 || query.length > 120) {
              return Response.json(
                { error: "Enter a search between 2 and 120 characters." },
                { status: 400 },
              );
            }

            const result = await youtubeApi<SearchResponse>(credentials, "search", {
              part: "snippet",
              type: "video",
              maxResults: "8",
              order: "relevance",
              q: query,
            });

            return Response.json(
              {
                items: (result.items ?? []).flatMap((item) => {
                  const id = item.id?.videoId;
                  const snippet = item.snippet;
                  return id && snippet
                    ? [
                        {
                          id,
                          title: snippet.title ?? "Untitled video",
                          description: snippet.description ?? "",
                          channelTitle: snippet.channelTitle ?? "Unknown channel",
                          channelId: snippet.channelId ?? "",
                          publishedAt: snippet.publishedAt ?? null,
                          thumbnail:
                            snippet.thumbnails?.high?.url ??
                            snippet.thumbnails?.medium?.url ??
                            null,
                          url: `https://www.youtube.com/watch?v=${id}`,
                        },
                      ]
                    : [];
                }),
                totalResults: result.pageInfo?.totalResults ?? 0,
              },
              { headers: { "Cache-Control": "private, no-store" } },
            );
          }

          if (action === "channel") {
            const result = await youtubeApi<ChannelResponse>(credentials, "channels", {
              part: "snippet,statistics,contentDetails",
              mine: "true",
            });
            const channel = result.items?.[0];
            if (!channel?.id) {
              return Response.json(
                { error: "No YouTube channel was found." },
                { status: 404 },
              );
            }

            return Response.json(
              {
                id: channel.id,
                title: channel.snippet?.title ?? "YouTube channel",
                description: channel.snippet?.description ?? "",
                customUrl: channel.snippet?.customUrl ?? null,
                thumbnail: channel.snippet?.thumbnails?.medium?.url ?? null,
                statistics: {
                  views: channel.statistics?.viewCount ?? "0",
                  subscribers: channel.statistics?.hiddenSubscriberCount
                    ? null
                    : (channel.statistics?.subscriberCount ?? null),
                  videos: channel.statistics?.videoCount ?? "0",
                },
                uploadsPlaylistId: channel.contentDetails?.relatedPlaylists?.uploads ?? null,
                url: `https://www.youtube.com/channel/${channel.id}`,
              },
              { headers: { "Cache-Control": "private, no-store" } },
            );
          }

          if (action === "video") {
            const id = url.searchParams.get("id")?.trim() ?? "";
            if (!/^[A-Za-z0-9_-]{11}$/.test(id)) {
              return Response.json(
                { error: "Enter a valid YouTube video ID." },
                { status: 400 },
              );
            }

            const result = await youtubeApi<VideoResponse>(credentials, "videos", {
              part: "snippet,contentDetails,statistics",
              id,
            });
            const video = result.items?.[0];
            if (!video?.id) {
              return Response.json(
                { error: "That video could not be found." },
                { status: 404 },
              );
            }

            return Response.json(
              {
                id: video.id,
                title: video.snippet?.title ?? "Untitled video",
                description: video.snippet?.description ?? "",
                channelTitle: video.snippet?.channelTitle ?? "Unknown channel",
                channelId: video.snippet?.channelId ?? "",
                publishedAt: video.snippet?.publishedAt ?? null,
                duration: video.contentDetails?.duration ?? null,
                thumbnail:
                  video.snippet?.thumbnails?.high?.url ??
                  video.snippet?.thumbnails?.medium?.url ??
                  null,
                statistics: {
                  views: video.statistics?.viewCount ?? null,
                  likes: video.statistics?.likeCount ?? null,
                  comments: video.statistics?.commentCount ?? null,
                },
                url: `https://www.youtube.com/watch?v=${video.id}`,
              },
              { headers: { "Cache-Control": "private, no-store" } },
            );
          }

          return Response.json({ error: "Unknown YouTube action." }, { status: 400 });
        } catch (error) {
          if (error instanceof Response) {
            const message = await error.text();
            return Response.json({ error: message }, { status: error.status });
          }
          console.error("YouTube data request failed", error);
          return Response.json(
            { error: "YouTube is temporarily unavailable." },
            { status: 500 },
          );
        }
      },
    },
  },
});
