import { createFileRoute } from "@tanstack/react-router";
import { ChatWorkspace } from "@/components/chat-workspace";

export const Route = createFileRoute("/_authenticated/chat/$threadId")({
  head: () => ({
    meta: [
      { title: "Conversation — Vela AI" },
      {
        name: "description",
        content:
          "Think through questions, ideas, and projects with Vela, your thoughtful AI assistant.",
      },
      { property: "og:title", content: "Your conversation with Vela" },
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
  return <ChatWorkspace key={threadId} threadId={threadId} />;
}
