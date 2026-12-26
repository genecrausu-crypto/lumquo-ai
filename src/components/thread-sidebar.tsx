import { Link, useNavigate } from "@tanstack/react-router";
import {
  Clapperboard, Scissors,
  LogOut,
  MessageSquareText,
  Plus,
  Trash2,
  X,
  ArrowUpRight,
  Settings2,
  Search,
  Plug,
  Workflow,
} from "lucide-react";
import type { User } from "@supabase/supabase-js";
import { useState } from "react";
import { LumquoLogo } from "@/components/lumquo-logo";
import { Button } from "@/components/ui/button";
import type { ChatThread } from "@/lib/chat-history";
import { removeThread } from "@/lib/chat-history";
import { cn } from "@/lib/utils";
import { formatPremiumPrice, type PlanId } from "@/lib/plans";
import { supabase } from "@/integrations/supabase/client";
import type { Profile } from "@/lib/profiles";

export function ThreadSidebar({
  threads,
  activeThreadId,
  projectId,
  plan,
  user,
  profile,
  onClose,
  onThreadsChange,
  onUpgrade,
  onProfile,
}: {
  threads: ChatThread[];
  activeThreadId?: string;
  projectId?: string;
  plan: PlanId;
  user: User | null;
  profile: Profile | null;
  onClose?: () => void;
  onThreadsChange: () => Promise<void>;
  onUpgrade: () => void;
  onProfile: () => void;
}) {
  const navigate = useNavigate();
  const [deleting, setDeleting] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const visibleThreads = threads.filter((thread) => thread.title.toLowerCase().includes(search.trim().toLowerCase()));

  function newChat() {
    onClose?.();
    void navigate({
      to: "/chat/$threadId",
      params: { threadId: crypto.randomUUID() },
      ...(projectId ? { search: { projectId } } : {}),
    });
  }

  async function deleteChat(threadId: string) {
    setDeleting(threadId);
    try {
      await removeThread(threadId);
      await onThreadsChange();
      if (activeThreadId === threadId)
        void navigate({
          to: "/chat/$threadId",
          params: { threadId: crypto.randomUUID() },
          ...(projectId ? { search: { projectId } } : {}),
        });
    } finally {
      setDeleting(null);
    }
  }

  async function signOut() {
    await supabase.auth.signOut();
    window.location.assign("/");
  }

  return (
    <div className="flex h-full w-full flex-col border-r border-sidebar-border/70 bg-sidebar text-sidebar-foreground">
      <div className="flex h-[76px] items-center justify-between border-b border-sidebar-border/60 px-5">
        <Link to="/" aria-label="Lumquo home">
          <LumquoLogo />
        </Link>
        {onClose && (
          <Button
            variant="ghost"
            size="icon"
            className="text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground md:hidden"
            onClick={onClose}
          >
            <X />
          </Button>
        )}
      </div>
      <div className="px-3 pt-5">
        <p className="mb-2 px-3 text-[10px] font-semibold uppercase tracking-[0.16em] text-sidebar-foreground/40">Workspace</p>
        <Button
          className="h-10 w-full justify-start gap-3 rounded-xl bg-sidebar-primary text-sidebar-primary-foreground shadow-sm shadow-primary/10 transition-all hover:-translate-y-px hover:bg-sidebar-primary/90"
          onClick={newChat}
        >
          <Plus className="size-4" /> New chat
        </Button>
        <Link
          to="/videos"
          onClick={onClose}
          className="mt-1 flex h-10 items-center gap-3 rounded-xl px-4 text-sm text-sidebar-foreground/70 transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
        >
          <Clapperboard className="size-4 text-sidebar-primary" /> Video studio
        </Link>
        <Link
          to="/editor"
          onClick={onClose}
          className="flex h-10 items-center gap-3 rounded-xl px-4 text-sm text-sidebar-foreground/70 transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
        >
          <Scissors className="size-4 text-sidebar-primary" /> Video editor
        </Link>
        <Link
          to="/integrations"
          onClick={onClose}
          className="flex h-10 items-center gap-3 rounded-xl px-4 text-sm text-sidebar-foreground/70 transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
        >
          <Plug className="size-4 text-sidebar-primary" /> Integrations
        </Link>
        <Link
          to="/workspace"
          onClick={onClose}
          className="flex h-10 items-center gap-3 rounded-xl px-4 text-sm text-sidebar-foreground/70 transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
        >
          <Workflow className="size-4 text-sidebar-primary" /> Collaboration
        </Link>
      </div>
      <div className="mt-7 min-h-0 flex-1 overflow-y-auto px-3">
        <div className="mb-3 flex items-center justify-between px-3">
          <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-sidebar-foreground/40">Recent chats</p>
          <span className="text-[10px] tabular-nums text-sidebar-foreground/35">{threads.length}</span>
        </div>
        <label className="relative mb-3 block">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-sidebar-foreground/35" />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Find a conversation"
            aria-label="Find a conversation"
            className="h-9 w-full rounded-lg border border-sidebar-border/70 bg-background/40 pl-9 pr-3 text-xs outline-none transition-colors placeholder:text-sidebar-foreground/35 focus:border-sidebar-primary/60 focus:bg-background/70"
          />
        </label>
        {threads.length === 0 ? (
          <div className="mx-3 mt-5 rounded-xl border border-sidebar-border p-4">
            <MessageSquareText className="mb-3 size-5 text-sidebar-primary" />
            <p className="text-sm font-medium">Space for a fresh thought</p>
            <p className="mt-1 text-xs leading-5 text-sidebar-foreground/55">
              Your saved conversations will appear here.
            </p>
          </div>
        ) : visibleThreads.length === 0 ? (
          <p className="px-3 py-5 text-xs text-sidebar-foreground/45">
            No matching conversations.
          </p>
        ) : (
          <div className="space-y-1">
            {visibleThreads.map((thread) => (
              <div
                key={thread.id}
                className={cn(
                  "group flex items-center rounded-lg border border-transparent transition-all hover:bg-sidebar-accent/70",
                  activeThreadId === thread.id && "border-sidebar-border/60 bg-sidebar-accent shadow-sm",
                )}
              >
                <Link
                  to="/chat/$threadId"
                  params={{ threadId: thread.id }}
                  search={projectId ? { projectId } : {}}
                  onClick={onClose}
                  className="min-w-0 flex-1 truncate px-3 py-2.5 text-[13px] text-sidebar-foreground/70 transition-colors group-hover:text-sidebar-accent-foreground"
                >
                  {thread.title}
                </Link>
                <button
                  type="button"
                  aria-label={`Delete ${thread.title}`}
                  disabled={deleting === thread.id}
                  className="mr-1 rounded-md p-2 text-sidebar-foreground/35 transition-opacity hover:text-sidebar-foreground focus:opacity-100 group-hover:opacity-100 [@media(hover:hover)]:opacity-0 disabled:opacity-30"
                  onClick={() => void deleteChat(thread.id)}
                >
                  <Trash2 className="size-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
      <div className="border-t border-sidebar-border/60 p-3 pt-4">
        {plan !== "premium" && (
          <button
            type="button"
            onClick={onUpgrade}
            className="mb-3 w-full rounded-xl border border-sidebar-border/70 bg-gradient-to-br from-sidebar-accent to-sidebar-accent/40 p-4 text-left transition-all hover:border-sidebar-primary/30 hover:bg-sidebar-accent/80"
          >
            <span className="flex items-center justify-between text-sm font-semibold">
              Think further with Pro <ArrowUpRight className="size-4 text-sidebar-primary" />
            </span>
            <span className="mt-1 block text-xs leading-5 text-sidebar-foreground/55">
              More creative capacity, advanced tools and deeper reasoning. {formatPremiumPrice()}
              /month.
            </span>
          </button>
        )}
        <div className="flex items-center gap-3 rounded-xl px-2 py-2 transition-colors hover:bg-sidebar-accent/40">
          <div className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-sidebar-primary font-display text-lg text-sidebar-primary-foreground">
            {profile?.avatar_url ? (
              <img src={profile.avatar_url} alt="" className="size-full object-cover" />
            ) : (
              (profile?.display_name?.[0] ?? user?.email?.[0] ?? "L").toUpperCase()
            )}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-medium">
              {profile?.display_name || user?.email || "Your account"}
            </p>
            <p className="mt-0.5 text-[11px] capitalize text-sidebar-foreground/45">{plan} plan</p>
          </div>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Edit profile"
            className="size-8 text-sidebar-foreground/50 hover:bg-sidebar-accent hover:text-sidebar-foreground"
            onClick={onProfile}
          >
            <Settings2 className="size-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Sign out"
            className="size-8 text-sidebar-foreground/50 hover:bg-sidebar-accent hover:text-sidebar-foreground"
            onClick={() => void signOut()}
          >
            <LogOut className="size-4" />
          </Button>
        </div>
      </div>
    </div>
  );
}
