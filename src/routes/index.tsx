import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { ChatWorkspace } from "@/components/chat-workspace";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Lumquo — A little clarity. A lot of possibility." },
      {
        name: "description",
        content:
          "A fresh space to think, write, and explore with Lumquo. Start a conversation and keep your ideas together.",
      },
      { property: "og:title", content: "Lumquo — Your space to think" },
      {
        property: "og:description",
        content: "Thoughtful AI conversations, private saved chats, and deeper Pro reasoning.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: HomePage,
});

function HomePage() {
  const navigate = useNavigate();
  useEffect(() => {
    let active = true;
    void supabase.auth.getUser().then(({ data }) => {
      if (active && data.user)
        void navigate({
          to: "/chat/$threadId",
          params: { threadId: crypto.randomUUID() },
          search: { projectId: undefined },
          replace: true,
        });
    });
    return () => {
      active = false;
    };
  }, [navigate]);
  return <ChatWorkspace threadId="new" guest />;
}
