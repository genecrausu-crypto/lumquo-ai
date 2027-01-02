import { createFileRoute } from "@tanstack/react-router";
import { ChatWorkspace } from "@/components/chat-workspace";

export const Route = createFileRoute("/_authenticated/chat/$threadId")({
  validateSearch: (search: Record<string, unknown>) => ({
    projectId: typeof search["projectId"] === "string" ? search["projectId"] : undefined,
  }),
  head: () => ({
    meta: [
      { title: "Conversation — Lumquo AI" },
      {
        name: "description",
        content:
          "Think through questions, ideas, and projects with Lumquo, your thoughtful AI assistant.",
      },
      { property: "og:title", content: "Your conversation with Lumquo" },
      {
        property: "og:description",
        content: "A calm, thoughtful AI conversation with saved history.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: ThreadPage,
});

function ThreadPage() {
  const { threadId } = Route.useParams();
  const { projectId } = Route.useSearch();
  return <ChatWorkspace key={threadId} threadId={threadId} {...(projectId ? { projectId } : {})} />;
}
