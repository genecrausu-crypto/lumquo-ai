import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import {
  Box,
  Bot,
  CheckCircle2,
  Code2,
  Gamepad2,
  Github,
  Globe,
  Plug,
  Search,
  ShieldCheck,
  Sparkles,
  Workflow,
  Youtube,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { LumquoLogo } from "@/components/lumquo-logo";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/integrations")({
  head: () => ({
    meta: [
      { title: "Integrations — Lumquo" },
      { name: "description", content: "Connect the apps and tools you use to Lumquo." },
    ],
  }),
  component: IntegrationsPage,
});

type Category = "All" | "Web apps" | "Desktop apps" | "Developer tools";
type Connector = {
  id: string;
  name: string;
  description: string;
  category: Exclude<Category, "All">;
  status: "Available" | "In development" | "Planned";
  icon: typeof Youtube;
  accent: string;
  detail: string;
};

const connectors: Connector[] = [
  {
    id: "youtube",
    name: "YouTube",
    description: "Search videos, explore your channel and inspect public video details.",
    category: "Web apps",
    status: "Available",
    icon: Youtube,
    accent: "text-red-500",
    detail: "Read-only YouTube search, channel insights and video metadata.",
  },
  {
    id: "chatgpt",
    name: "ChatGPT",
    description: "Let ChatGPT access your Lumquo chats, projects and approved tools through a secure connection.",
    category: "Web apps",
    status: "Available",
    icon: Bot,
    accent: "text-primary",
    detail:
      "The remote MCP server and OAuth consent flow are deployed, so ChatGPT can call Lumquo tools. Letting Lumquo use your ChatGPT plan requires a separate OpenAI approval for remotely hosted apps; shared task execution is still in development.",
  },
  {
    id: "chatgpt-plan",
    name: "ChatGPT plan usage",
    description: "Let Lumquo use eligible ChatGPT plan allowance for its AI requests.",
    category: "Web apps",
    status: "Planned",
    icon: Bot,
    accent: "text-primary",
    detail:
      "OpenAI supports plan usage for eligible open-source/local apps. Remotely hosted apps like Lumquo must request approval first. This does not give Lumquo access to ChatGPT conversations or memories.",
  },
  {
    id: "browser",
    name: "Browser operator",
    description: "Let Lumquo search Google, browse websites and complete authorized multi-step tasks.",
    category: "Web apps",
    status: "In development",
    icon: Globe,
    accent: "text-primary",
    detail:
      "An isolated browser worker is planned for navigation, page interaction, downloads and uploads. Sign-ins, MFA/CAPTCHA and consequential actions will retain approval gates.",
  },
  {
    id: "blender",
    name: "Blender",
    description: "Create and modify scenes, materials, animations and render jobs.",
    category: "Desktop apps",
    status: "In development",
    icon: Box,
    accent: "text-orange-400",
    detail: "Pair a desktop companion to an active project, synchronize validated scene plans through the Blender add-on, and manage device permissions. Game-ready mesh transfer and full asset workflows are still in development.",
  },
  {
    id: "roblox",
    name: "Roblox Studio",
    description: "Build game systems, inspect projects and iterate on Luau scripts.",
    category: "Desktop apps",
    status: "In development",
    icon: Gamepad2,
    accent: "text-foreground",
    detail: "A first Studio plugin and paired local bridge can transfer reviewed Luau scripts into a Lumquo Review folder; Script and LocalScript imports stay disabled. Full place generation, playtesting, error repair and publishing are still in development.",
  },
  {
    id: "github",
    name: "GitHub",
    description: "Understand repositories, edit code, review changes and manage issues.",
    category: "Developer tools",
    status: "Planned",
    icon: Github,
    accent: "text-foreground",
    detail: "Repository-scoped access with explicit permissions before any write action.",
  },
  {
    id: "shared-workspace",
    name: "Shared AI workspace",
    description: "Give Lumquo and ChatGPT a common project board for tasks, dependencies, artifacts and reviews.",
    category: "Developer tools",
    status: "In development",
    icon: Workflow,
    accent: "text-primary",
    detail:
      "The development branch now contains the per-user task schema and ChatGPT MCP tools for creating projects, assigning tasks, claiming work and submitting results for review. The database migration and MCP deployment have not been applied to the live service.",
  },
  {
    id: "mcp",
    name: "MCP servers",
    description: "Extend Lumquo with tools exposed by compatible Model Context Protocol servers.",
    category: "Developer tools",
    status: "Planned",
    icon: Plug,
    accent: "text-primary",
    detail:
      "Remote MCP connections will use per-server approvals and tool-level permission prompts.",
  },
  {
    id: "drive",
    name: "Google Drive",
    description: "Find, read and organize files you choose to share with Lumquo.",
    category: "Web apps",
    status: "Planned",
    icon: Workflow,
    accent: "text-emerald-500",
    detail: "Google OAuth with limited scopes and file-level access where supported.",
  },
];
const categories: Category[] = ["All", "Web apps", "Desktop apps", "Developer tools"];

type YouTubeSearchItem = {
  id: string;
  title: string;
  description: string;
  channelTitle: string;
  publishedAt: string | null;
  thumbnail: string | null;
  url: string;
};
type YouTubeVideoDetails = {
  title: string;
  description: string;
  channelTitle: string;
  duration: string | null;
  statistics: {
    views: string | null;
    likes: string | null;
    comments: string | null;
  };
  url: string;
};
type YouTubeChannel = {
  title: string;
  description: string;
  thumbnail: string | null;
  url: string;
  statistics: {
    views: string;
    subscribers: string | null;
    videos: string;
  };
};


function DesktopBridgePanel() {
 const [projects,setProjects]=useState<Array<{id:string;title:string}>>([]);
 const [projectId,setProjectId]=useState("");
 const [label,setLabel]=useState("My Blender computer");
 const [scopes,setScopes]=useState(["scene:read","scene:write"]);
 const [challenge,setChallenge]=useState("");
 const [credential,setCredential]=useState("");
 const [devices,setDevices]=useState<Array<{device_id:string;label:string;status:string;scopes:string[];expires_at:string}>>([]);
 const [busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 async function api(body:Record<string,unknown>) {
  const {data}=await supabase.auth.getSession(), token=data.session?.access_token;
  if(!token) throw new Error("Please sign in again.");
  const response=await fetch("/api/agent/desktop-bridge",{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify(body),cache:"no-store"});
  const result=await response.json() as Record<string,unknown>;
  if(!response.ok) throw new Error(typeof result["error"]==="string"?result["error"]:"Desktop bridge request failed.");
  return result;
 }
 async function refresh(id=projectId) {
  if(!id)return;
  const result=await api({action:"list_devices",project_id:id});
  setDevices(Array.isArray(result["devices"])?result["devices"] as typeof devices:[]);
 }
 useEffect(()=>{
  let cancelled=false;
  void (async()=>{
   const {data}=await supabase.auth.getSession(),token=data.session?.access_token;
   if(!token)throw new Error("Please sign in again.");
   const response=await fetch("/api/agent/workspace",{headers:{Authorization:"Bearer "+token},cache:"no-store"});
   const result=await response.json() as {projects?:Array<{id:string;title:string;status:string}>;error?:string};
   if(!response.ok)throw new Error(result.error??"Could not load projects.");
   const active=(result.projects??[]).filter(p=>p.status==="active");
   if(!cancelled){setProjects(active);setProjectId(active[0]?.id??"");}
  })().catch(e=>{if(!cancelled)setError(e instanceof Error?e.message:"Could not load projects.");});
  return ()=>{cancelled=true;};
 },[]);
 useEffect(()=>{setChallenge("");setCredential("");if(projectId)void refresh(projectId).catch(e=>setError(e instanceof Error?e.message:"Could not load devices."));},[projectId]);
 async function createChallenge(){
  setBusy(true);setError("");setNotice("");setCredential("");
  try{const result=await api({action:"create_challenge",project_id:projectId,device_label:label.trim(),scopes});if(typeof result["challenge"]!=="string")throw new Error("No pairing challenge returned.");setChallenge(result["challenge"] as string);setNotice("Review project and permissions before approving.");}
  catch(e){setError(e instanceof Error?e.message:"Pairing request failed.");}finally{setBusy(false);}
 }
 async function approve(){
  if(!challenge||!window.confirm("Approve this desktop device and issue its one-time credential?"))return;
  setBusy(true);setError("");setNotice("");
  try{const result=await api({action:"approve_pairing",challenge,scopes,confirmed:true});if(typeof result["credential"]!=="string")throw new Error("No device credential returned.");setCredential(result["credential"] as string);setChallenge("");setNotice("Paired. Copy the credential into the companion's hidden prompt.");await refresh();}
  catch(e){setError(e instanceof Error?e.message:"Pairing approval failed.");}finally{setBusy(false);}
 }
 async function revoke(id:string){
  if(!window.confirm("Revoke this device? Its next request will be rejected."))return;
  setBusy(true);setError("");
  try{await api({action:"revoke_device",device_id:id,confirmed:true});await refresh();setNotice("Device revoked.");}
  catch(e){setError(e instanceof Error?e.message:"Revocation failed.");}finally{setBusy(false);}
 }
 return <div className="mt-4 space-y-3 rounded-xl border border-border bg-background/70 p-3">
  <div><p className="text-xs font-semibold">Desktop device pairing</p><p className="mt-1 text-[11px] text-muted-foreground">Pair one device to one active project. Credentials are shown once and should be stored in your OS credential manager.</p></div>
  <label className="block space-y-1 text-xs"><span>Project</span><select value={projectId} onChange={e=>setProjectId(e.target.value)} className="w-full rounded-lg border border-border bg-background px-3 py-2">{projects.length?projects.map(p=><option key={p.id} value={p.id}>{p.title}</option>):<option value="">No active projects</option>}</select></label>
  <label className="block space-y-1 text-xs"><span>Device label</span><Input value={label} onChange={e=>setLabel(e.target.value)} maxLength={80}/></label>
  <div className="space-y-2 text-xs"><p className="font-medium">Permissions</p>{([["scene:read","Read Blender scene plans"],["scene:write","Upload Blender scene plans"],["artifact:read","Read Roblox scripts"],["artifact:write","Upload Roblox scripts"]] as const).map(([scope,title])=><label key={scope} className="flex items-center gap-2 text-muted-foreground"><input type="checkbox" checked={scopes.includes(scope)} onChange={e=>{setScopes(v=>e.target.checked?[...v,scope]:v.filter(x=>x!==scope));setChallenge("");setCredential("");}}/>{title}</label>)}</div>
  <button type="button" disabled={busy||!projectId||!label.trim()||!scopes.length} onClick={()=>void createChallenge()} className="w-full rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50">{busy?"Working…":"Create pairing request"}</button>
  {challenge&&<div className="space-y-2 rounded-lg border p-3"><p className="text-xs font-semibold">Pairing challenge · expires in 10 minutes</p><code className="block break-all bg-muted p-2 text-[10px]">{challenge}</code><button type="button" disabled={busy} onClick={()=>void approve()} className="w-full rounded-lg border border-primary/40 px-3 py-2 text-xs font-semibold text-primary">Approve and issue credential</button></div>}
  {credential&&<div className="space-y-2 rounded-lg border border-amber-500/30 p-3"><p className="text-xs font-semibold">One-time device credential</p><code className="block break-all bg-muted p-2 text-[10px]">{credential}</code><button type="button" onClick={()=>void navigator.clipboard.writeText(credential).then(()=>setNotice("Copied. Paste into the companion now.")).catch(()=>setError("Clipboard blocked; copy manually."))} className="w-full rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground">Copy credential</button><p className="text-[11px] text-muted-foreground">Do not share this credential. It cannot be retrieved again.</p></div>}
  <div className="space-y-2 border-t border-border pt-3"><div className="flex justify-between"><p className="text-xs font-semibold">Paired devices</p><button type="button" disabled={busy||!projectId} onClick={()=>void refresh().catch(e=>setError(e instanceof Error?e.message:"Refresh failed."))} className="text-[11px] text-primary">Refresh</button></div>{devices.length?devices.map(d=><div key={d.device_id} className="flex items-center justify-between gap-2 rounded-lg border p-2"><div className="min-w-0"><p className="truncate text-xs font-medium">{d.label}</p><p className="text-[10px] text-muted-foreground">{d.status} · {d.scopes.join(", ")}</p><p className="text-[10px] text-muted-foreground">Expires {new Date(d.expires_at).toLocaleDateString()}</p></div>{d.status==="active"&&<button type="button" disabled={busy} onClick={()=>void revoke(d.device_id)} className="rounded border border-destructive/30 px-2 py-1 text-[10px] text-destructive">Revoke</button>}</div>):<p className="text-[11px] text-muted-foreground">No paired devices for this project.</p>}</div>
  {notice&&<p role="status" className="text-[11px] text-emerald-600">{notice}</p>}{error&&<p role="alert" className="text-[11px] text-destructive">{error}</p>}
 </div>;
}

function IntegrationsPage() {
  const [category, setCategory] = useState<Category>("All");
  const [search, setSearch] = useState("");
  const [youtubeConnection, setYoutubeConnection] = useState<{
    id: string;
    account_label: string | null;
  } | null>(null);
  const [youtubeBusy, setYoutubeBusy] = useState(false);
  const [youtubeError, setYoutubeError] = useState("");
  const [youtubeQuery, setYoutubeQuery] = useState("");
  const [youtubeResults, setYoutubeResults] = useState<YouTubeSearchItem[]>([]);
  const [youtubeChannel, setYoutubeChannel] = useState<YouTubeChannel | null>(null);
  const [youtubeDetails, setYoutubeDetails] = useState<Record<string, YouTubeVideoDetails>>({});
  const [youtubeLoading, setYoutubeLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const { data } = await supabase.auth.getSession();
      const accessToken = data.session?.access_token;
      if (!accessToken) return;
      const response = await fetch("/api/integrations/youtube/status", {
        headers: { Authorization: "Bearer " + accessToken },
        cache: "no-store",
      });
      if (!response.ok) return;
      const result = (await response.json()) as {
        connections?: Array<{ id: string; account_label: string | null }>;
      };
      if (!cancelled) setYoutubeConnection(result.connections?.[0] ?? null);
    })().catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  async function youtubeData(params: Record<string, string>) {
    const { data } = await supabase.auth.getSession();
    const accessToken = data.session?.access_token;
    if (!accessToken) throw new Error("Please sign in again.");
    const query = new URLSearchParams(params);
    const response = await fetch("/api/integrations/youtube/data?" + query.toString(), {
      headers: { Authorization: "Bearer " + accessToken },
      cache: "no-store",
    });
    const result = (await response.json()) as Record<string, unknown>;
    if (!response.ok) {
      throw new Error(typeof result["error"] === "string" ? result["error"] : "YouTube request failed.");
    }
    return result;
  }

  async function searchYoutube() {
    if (youtubeQuery.trim().length < 2) {
      setYoutubeError("Enter at least 2 characters to search.");
      return;
    }
    setYoutubeLoading(true);
    setYoutubeError("");
    try {
      const result = await youtubeData({ action: "search", q: youtubeQuery.trim() });
      setYoutubeResults(Array.isArray(result["items"]) ? (result["items"] as YouTubeSearchItem[]) : []);
    } catch (error) {
      setYoutubeError(error instanceof Error ? error.message : "YouTube search failed.");
    } finally {
      setYoutubeLoading(false);
    }
  }

  async function loadYoutubeChannel() {
    setYoutubeLoading(true);
    setYoutubeError("");
    try {
      setYoutubeChannel((await youtubeData({ action: "channel" })) as unknown as YouTubeChannel);
    } catch (error) {
      setYoutubeError(error instanceof Error ? error.message : "Could not load your channel.");
    } finally {
      setYoutubeLoading(false);
    }
  }

  async function loadYoutubeVideo(id: string) {
    setYoutubeLoading(true);
    setYoutubeError("");
    try {
      const detail = (await youtubeData({
        action: "video",
        id,
      })) as unknown as YouTubeVideoDetails;
      setYoutubeDetails((current) => ({ ...current, [id]: detail }));
    } catch (error) {
      setYoutubeError(error instanceof Error ? error.message : "Could not load video details.");
    } finally {
      setYoutubeLoading(false);
    }
  }

  async function connectYoutube() {
    setYoutubeBusy(true);
    setYoutubeError("");
    try {
      const { data } = await supabase.auth.getSession();
      const accessToken = data.session?.access_token;
      if (!accessToken) throw new Error("Please sign in again.");
      const response = await fetch("/api/integrations/youtube/start", {
        method: "POST",
        headers: { Authorization: "Bearer " + accessToken },
      });
      const result = (await response.json()) as { url?: string; error?: string };
      if (!response.ok || !result.url)
        throw new Error(result["error"] ?? "Could not start YouTube connection.");
      window.location.assign(result.url);
    } catch (error) {
      setYoutubeError(error instanceof Error ? error.message : "YouTube connection failed.");
      setYoutubeBusy(false);
    }
  }

  async function disconnectYoutube() {
    setYoutubeBusy(true);
    setYoutubeError("");
    try {
      const { data } = await supabase.auth.getSession();
      const accessToken = data.session?.access_token;
      if (!accessToken) throw new Error("Please sign in again.");
      const response = await fetch("/api/integrations/youtube/disconnect", {
        method: "POST",
        headers: { Authorization: "Bearer " + accessToken },
      });
      const result = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(result["error"] ?? "Could not disconnect YouTube.");
      setYoutubeConnection(null);
    } catch (error) {
      setYoutubeError(error instanceof Error ? error.message : "YouTube disconnect failed.");
    } finally {
      setYoutubeBusy(false);
    }
  }
  const visible = useMemo(
    () =>
      connectors.filter(
        (item) =>
          (category === "All" || item.category === category) &&
          `${item.name} ${item.description}`.toLowerCase().includes(search.trim().toLowerCase()),
      ),
    [category, search],
  );

  return (
    <div className="min-h-dvh bg-background">
      <header className="sticky top-0 z-30 border-b border-border/70 bg-background/85 backdrop-blur-xl">
        <div className="mx-auto flex h-[72px] max-w-6xl items-center justify-between gap-4 px-5">
          <Link to="/" aria-label="Lumquo home">
            <LumquoLogo />
          </Link>
          <nav className="flex items-center gap-1">
            <Link
              to="/chat"
              className="hidden rounded-lg px-3 py-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground sm:block"
            >
              Chat
            </Link>
            <Link
              to="/videos"
              className="rounded-lg px-3 py-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            >
              Studio
            </Link>
            <Link
              to="/editor"
              search={{ projectId: undefined }}
              className="hidden rounded-lg px-3 py-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground sm:block"
            >
              Editor
            </Link>
            <span
              aria-current="page"
              className="rounded-lg bg-primary/10 px-3 py-2 text-xs font-semibold text-primary"
            >
              Integrations
            </span>
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-5 py-10 sm:py-14">
        <div className="max-w-3xl">
          <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-primary/20 bg-primary/5 px-3 py-1.5 text-xs font-medium text-primary">
            <Plug className="size-3.5" /> Lumquo ecosystem
          </div>
          <h1 className="font-display text-4xl font-normal tracking-tight sm:text-5xl">
            Your tools, working together.
          </h1>
          <p className="mt-4 max-w-2xl text-sm leading-6 text-muted-foreground sm:text-base">
            Connect the services you use and let Lumquo help across your projects. Every connection
            will be permission-based, revocable and scoped to the access it actually needs.
          </p>
        </div>

        <div className="mt-9 grid gap-3 rounded-2xl border border-border bg-card/60 p-4 sm:grid-cols-[1fr_auto] sm:items-center sm:p-5">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 rounded-xl bg-primary/10 p-2.5 text-primary">
              <ShieldCheck className="size-5" />
            </div>
            <div>
              <p className="text-sm font-semibold">Your access stays in your hands</p>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">
                Connections will require explicit authorization. Lumquo will ask before sensitive
                actions such as publishing, deleting or changing a project.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <CheckCircle2 className="size-4 text-primary" /> Permission-first design
          </div>
        </div>

        <div className="mt-10 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-semibold tracking-tight">Explore integrations</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              The first connectors are being built now.
            </p>
          </div>
          <div className="relative w-full sm:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search integrations"
              className="pl-9"
            />
          </div>
        </div>
        <div className="mt-5 flex flex-wrap gap-2">
          {categories.map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => setCategory(item)}
              className={cn(
                "rounded-full border px-3.5 py-2 text-xs font-medium transition-colors",
                category === item
                  ? "border-primary/30 bg-primary/10 text-primary"
                  : "border-border text-muted-foreground hover:bg-accent hover:text-foreground",
              )}
            >
              {item}
            </button>
          ))}
        </div>

        <div className="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {visible.map((item) => {
            const Icon = item.icon;
            return (
              <article
                key={item.id}
                className="group flex min-h-[248px] flex-col rounded-2xl border border-border bg-card p-5 transition-all hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-lg hover:shadow-primary/5"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex size-11 items-center justify-center rounded-xl border border-border bg-background">
                    <Icon className={cn("size-5", item.accent)} />
                  </div>
                  <span
                    className={cn(
                      "rounded-full px-2.5 py-1 text-[10px] font-semibold",
                      item.status === "In development"
                        ? "bg-primary/10 text-primary"
                        : "bg-muted text-muted-foreground",
                    )}
                  >
                    {item.status}
                  </span>
                </div>
                <div className="mt-4 flex items-center gap-2">
                  <h3 className="text-base font-semibold">{item.name}</h3>
                  <span className="rounded-md bg-muted px-2 py-0.5 text-[10px] text-muted-foreground">
                    {item.category}
                  </span>
                </div>
                <p className="mt-2 text-sm leading-5 text-muted-foreground">{item.description}</p>
                <div className="mt-auto border-t border-border/70 pt-4">
                  <p className="text-xs leading-5 text-muted-foreground">{item.detail}</p>
                  {item.id === "shared-workspace" ? (
                    <div className="mt-3">
                      <Link
                        to="/workspace"
                        className="inline-flex items-center gap-2 rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90"
                      >
                        Open workspace
                      </Link>
                    </div>
                  ) : item.id === "blender" ? (
                    <DesktopBridgePanel />
                  ) : item.id === "youtube" ? (
                    <div className="mt-3 space-y-2">
                      {youtubeConnection ? (
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-600">
                            <CheckCircle2 className="size-3.5" /> Connected
                            {youtubeConnection.account_label
                              ? " · " + youtubeConnection.account_label
                              : ""}
                          </span>
                          <button
                            type="button"
                            disabled={youtubeBusy}
                            onClick={() => void disconnectYoutube()}
                            className="rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent disabled:opacity-50"
                          >
                            Disconnect
                          </button>
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[11px] text-muted-foreground">
                            Read-only channel access
                          </span>
                          <button
                            type="button"
                            disabled={youtubeBusy}
                            onClick={() => void connectYoutube()}
                            className="rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50"
                          >
                            {youtubeBusy ? "Connecting…" : "Connect YouTube"}
                          </button>
                        </div>
                      )}
                      {youtubeError && (
                        <p role="alert" className="text-xs text-destructive">
                          {youtubeError}
                        </p>
                      )}
                      {youtubeConnection && (
                        <div className="mt-4 space-y-3 border-t border-border/70 pt-4">
                          <form
                            className="flex gap-2"
                            onSubmit={(event) => {
                              event.preventDefault();
                              void searchYoutube();
                            }}
                          >
                            <Input
                              value={youtubeQuery}
                              onChange={(event) => setYoutubeQuery(event.target.value)}
                              placeholder="Search YouTube videos…"
                              aria-label="Search YouTube videos"
                              className="min-w-0 text-xs"
                            />
                            <button
                              type="submit"
                              disabled={youtubeLoading || youtubeQuery.trim().length < 2}
                              className="shrink-0 rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50"
                            >
                              {youtubeLoading ? "Loading…" : "Search"}
                            </button>
                          </form>
                          <button
                            type="button"
                            onClick={() => void loadYoutubeChannel()}
                            disabled={youtubeLoading}
                            className="w-full rounded-lg border border-border px-3 py-2 text-xs font-medium transition-colors hover:bg-accent disabled:opacity-50"
                          >
                            View my channel insights
                          </button>
                          {youtubeChannel && (
                            <div className="rounded-xl border border-border bg-background/70 p-3">
                              <div className="flex items-center gap-3">
                                {youtubeChannel.thumbnail && (
                                  <img
                                    src={youtubeChannel.thumbnail}
                                    alt=""
                                    className="size-10 rounded-full object-cover"
                                  />
                                )}
                                <div className="min-w-0">
                                  <p className="truncate text-sm font-semibold">
                                    {youtubeChannel.title}
                                  </p>
                                  <a
                                    href={youtubeChannel.url}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="text-[11px] text-primary hover:underline"
                                  >
                                    Open channel ↗
                                  </a>
                                </div>
                              </div>
                              <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                                <div>
                                  <p className="text-sm font-semibold tabular-nums">
                                    {Number(youtubeChannel.statistics.views).toLocaleString()}
                                  </p>
                                  <p className="text-[10px] text-muted-foreground">Views</p>
                                </div>
                                <div>
                                  <p className="text-sm font-semibold tabular-nums">
                                    {youtubeChannel.statistics.subscribers
                                      ? Number(
                                          youtubeChannel.statistics.subscribers,
                                        ).toLocaleString()
                                      : "Hidden"}
                                  </p>
                                  <p className="text-[10px] text-muted-foreground">Subscribers</p>
                                </div>
                                <div>
                                  <p className="text-sm font-semibold tabular-nums">
                                    {Number(youtubeChannel.statistics.videos).toLocaleString()}
                                  </p>
                                  <p className="text-[10px] text-muted-foreground">Videos</p>
                                </div>
                              </div>
                            </div>
                          )}
                          {youtubeResults.length > 0 && (
                            <div className="space-y-3">
                              <p className="text-[11px] font-semibold text-muted-foreground">
                                {youtubeResults.length} search results
                              </p>
                              {youtubeResults.map((video) => {
                                const details = youtubeDetails[video.id];
                                return (
                                <div
                                  key={video.id}
                                  className="rounded-xl border border-border bg-background/70 p-2.5"
                                >
                                  <div className="flex gap-3">
                                    {video.thumbnail && (
                                      <img
                                        src={video.thumbnail}
                                        alt=""
                                        className="h-16 w-28 shrink-0 rounded-lg object-cover"
                                      />
                                    )}
                                    <div className="min-w-0 flex-1">
                                      <a
                                        href={video.url}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="line-clamp-2 text-xs font-semibold hover:text-primary"
                                      >
                                        {video.title}
                                      </a>
                                      <p className="mt-1 truncate text-[10px] text-muted-foreground">
                                        {video.channelTitle}
                                      </p>
                                      <button
                                        type="button"
                                        onClick={() => void loadYoutubeVideo(video.id)}
                                        disabled={youtubeLoading}
                                        className="mt-2 text-[10px] font-semibold text-primary hover:underline"
                                      >
                                        View details
                                      </button>
                                    </div>
                                  </div>
                                  {details && (
                                    <div className="mt-3 border-t border-border/70 pt-2 text-[11px] leading-5 text-muted-foreground">
                                      <p>
                                        {details.duration
                                          ? "Duration: " + details.duration + " · "
                                          : ""}
                                        {details.statistics.views
                                          ? Number(
                                              details.statistics.views,
                                            ).toLocaleString() + " views"
                                          : "View count unavailable"}
                                      </p>
                                      <p className="mt-1 line-clamp-4 whitespace-pre-wrap">
                                        {details.description}
                                      </p>
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                            </div>
                          )}
                          {!youtubeResults.length && youtubeQuery.trim().length >= 2 && (
                            <p className="text-[11px] text-muted-foreground">
                              Search for a topic to see matching videos here.
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="mt-3 flex items-center justify-between">
                      <span className="text-[11px] text-muted-foreground">Not connectable yet</span>
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground">
                        <Sparkles className="size-3.5 text-primary" /> Coming soon
                      </span>
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
        {visible.length === 0 && (
          <div className="mt-5 rounded-2xl border border-dashed border-border px-6 py-14 text-center">
            <p className="text-sm font-medium">No integrations found</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Try a different search or category.
            </p>
          </div>
        )}

        <section className="mt-12 rounded-2xl border border-border bg-gradient-to-br from-primary/[0.08] via-card to-card p-6 sm:p-8">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="max-w-2xl">
              <div className="flex items-center gap-2 text-primary">
                <Code2 className="size-4" />
                <span className="text-xs font-semibold uppercase tracking-wider">
                  Developer platform
                </span>
              </div>
              <h2 className="mt-3 text-xl font-semibold tracking-tight">
                Build your own Lumquo tools
              </h2>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">
                The long-term plugin system will support custom tools and compatible MCP servers,
                with clear permission boundaries, isolated execution and per-tool approvals.
              </p>
            </div>
            <div className="flex items-center gap-2 rounded-xl border border-border bg-background/70 px-4 py-3 text-xs text-muted-foreground">
              <Plug className="size-4 text-primary" /> Plugin SDK planned
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
