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
import { analyzeArchiveModDependencies, analyzeInstalledModDependencies, compareModManifests, createInstalledModManifest } from "@/lib/game-mod-manager";
import { GAME_MOD_SOURCES } from "@/lib/game-mod-catalogue";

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
    id: "game-mod-manager",
    name: "Game Mod Manager",
    description: "Install, inspect and safely remove 7 Days to Die mods from your Steam installation.",
    category: "Desktop apps",
    status: "In development",
    icon: Gamepad2,
    accent: "text-primary",
    detail: "A local desktop bridge can discover 7 Days to Die through Steam, preview ZIP mods, install them with backups and safely uninstall Lumquo-managed files. The browser never receives arbitrary filesystem access.",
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


type LocalModGame = {
  id: string;
  installation_id: string;
  name: string;
  mods_directory_exists: boolean;
  };
type LocalModInventory = {
  file_count: number;
  total_bytes: number;
  files: Array<{ path: string; size_bytes: number }>;
};
type LocalModInspection = {
  mod_count: number;
  mods: Array<{
    folder: string; name: string; display_name: string | null; author: string | null;
    version: string | null; description: string | null;
    dependencies: Array<{ name: string; version: string | null }>;
    metadata_status: "read" | "unknown"; warnings: string[];
  }>;
};
type LocalModPreview = {
  status: "ready" | "blocked";
  reason: string | null;
  mod_folders: string[];
  files: Array<{ path: string; size_bytes: number; operation: string; backup_required: boolean }>;
  ignored_entries: string[];
  conflicts: string[];
  file_count: number;
  total_bytes: number;
  overwrite_count: number;
  archive_mods?: Array<{
    folder: string;
    name: string;
    display_name: string | null;
    author: string | null;
    version: string | null;
    description: string | null;
    dependencies: Array<{ name: string; version: string | null }>;
    metadata_status: "read" | "unknown";
    warnings: string[];
  }>;
  archive_mod_metadata_truncated?: boolean;
};
type LocalManagedModInstall = {
  install_id: string;
  created_at: string | null;
  file_count: number;
  backup_count: number;
  mod_folders: string[];
};
type LocalModRecoveryRecord = {
  install_id: string;
  recovery_type: "install" | "uninstall";
  status: "rollback_required" | "uninstall_rollback_required" | "record_unreadable";
  failed_file_count: number | null;
  failed_files: string[];
  failed_files_truncated: boolean;
};
type LocalModApiResponse = {
  error?: unknown;
  inventory?: unknown;
  inspection?: unknown;
  installs?: unknown;
  recovery_records?: unknown;
  recovery_records_truncated?: unknown;
  games?: unknown;
  preview?: unknown;
  installation?: unknown;
  uninstall?: unknown;
};

function formatLocalBytes(bytes: number) {
  if (!Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes < 1024) return bytes + " B";
  const units = ["KB", "MB", "GB"];
  let value = bytes / 1024;
  let unit = units[0];
  for (let index = 1; index < units.length && value >= 1024; index += 1) {
    value /= 1024;
    unit = units[index];
  }
  return value.toFixed(1) + " " + unit;
}

function GameModManagerPanel() {
  const [appOrigin, setAppOrigin] = useState("");
  const [localToken, setLocalToken] = useState("");
  const [games, setGames] = useState<LocalModGame[]>([]);
  const [selectedInstallation, setSelectedInstallation] = useState("");
  const [inventory, setInventory] = useState<LocalModInventory | null>(null);
  const [modInspection, setModInspection] = useState<LocalModInspection | null>(null);
  const [managedInstalls, setManagedInstalls] = useState<LocalManagedModInstall[]>([]);
  const [recoveryRecords, setRecoveryRecords] = useState<LocalModRecoveryRecord[]>([]);
  const [recoveryRecordsTruncated, setRecoveryRecordsTruncated] = useState(false);
  const [modArchive, setModArchive] = useState<File | null>(null);
  const [overwriteExisting, setOverwriteExisting] = useState(false);
  const [preview, setPreview] = useState<LocalModPreview | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [clientManifestJson, setClientManifestJson] = useState("");
  const [serverManifestJson, setServerManifestJson] = useState("");
  const [manifestComparison, setManifestComparison] = useState<ReturnType<typeof compareModManifests> | null>(null);

  const dependencyReports = useMemo(
    () => analyzeInstalledModDependencies(
      (modInspection?.mods ?? []).map((mod) => ({
        folder: mod.folder,
        name: mod.name,
        displayName: mod.display_name,
        metadataStatus: mod.metadata_status,
        dependencies: mod.dependencies,
      })),
    ),
    [modInspection],
  );
  const dependencyReportsByFolder = useMemo(
    () => new Map(dependencyReports.map((report) => [report.folder, report])),
    [dependencyReports],
  );

  const archiveDependencyReports = useMemo(
    () => analyzeArchiveModDependencies(
      (preview?.archive_mods ?? []).map((mod) => ({
        folder: mod.folder,
        name: mod.name,
        displayName: mod.display_name,
        metadataStatus: mod.metadata_status,
        dependencies: mod.dependencies,
      })),
      (modInspection?.mods ?? []).map((mod) => ({
        folder: mod.folder,
        name: mod.name,
        displayName: mod.display_name,
        metadataStatus: mod.metadata_status,
        dependencies: mod.dependencies,
      })),
    ),
    [preview, modInspection],
  );
  const archiveDependencyReportsByFolder = useMemo(
    () => new Map(archiveDependencyReports.map((report) => [report.folder, report])),
    [archiveDependencyReports],
  );

  useEffect(() => {
    setAppOrigin(window.location.origin);
  }, []);

  const serveCommand = appOrigin
    ? "python integrations/desktop/lumquo_desktop_bridge.py --url " + appOrigin + " serve"
    : "Waiting for Lumquo address…";

  async function copyServeCommand() {
    try {
      await navigator.clipboard.writeText(serveCommand);
      setNotice("Copied the companion command. Run it from the Lumquo repository folder on this PC.");
    } catch {
      setError("Clipboard access is unavailable. Select and copy the command manually.");
    }
  }

  async function localRequest(
    path: string,
    options: {
      method?: "GET" | "POST";
      body?: BodyInit;
      json?: unknown;
      approval?: string;
      contentType?: string;
    } = {},
  ): Promise<LocalModApiResponse> {
    const token = localToken.trim();
    if (token.length < 24) throw new Error("Paste the local token printed by the desktop companion.");
    const headers: Record<string, string> = { "X-Lumquo-Local-Token": token };
    let body = options.body;
    if (options.json !== undefined) {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(options.json);
    } else if (options.contentType) {
      headers["Content-Type"] = options.contentType;
    }
    if (options.approval) headers["X-Lumquo-Install-Approval"] = options.approval;
    let response: Response;
    try {
      const requestInit: RequestInit = {
        method: options.method ?? "GET",
        mode: "cors",
        credentials: "omit",
        cache: "no-store",
        headers,
      };
      if (body !== undefined) requestInit.body = body;
      response = await fetch("http://127.0.0.1:8765" + path, requestInit);
    } catch {
      throw new Error("Could not reach the local companion. Check that it is running and that your browser allows this Lumquo site to access 127.0.0.1.");
    }
    const result = (await response.json().catch(() => ({}))) as LocalModApiResponse;
    if (!response.ok) {
      throw new Error(typeof result.error === "string" ? result.error : "Local companion request failed (" + response.status + ").");
    }
    return result;
  }

  async function loadSelectedGame(installationId: string) {
    const query = "?installation_id=" + encodeURIComponent(installationId);
    const [inventoryResult, installsResult, inspectionResult] = await Promise.all([
      localRequest("/v1/mod-manager/inventory" + query),
      localRequest("/v1/mod-manager/installs" + query),
      localRequest("/v1/mod-manager/mods" + query),
    ]);
    const inventoryData = inventoryResult.inventory as LocalModInventory | undefined;
    const installData = installsResult.installs as LocalManagedModInstall[] | undefined;
    const inspectionData = inspectionResult.inspection as LocalModInspection | undefined;
    const recoveryData = installsResult.recovery_records as LocalModRecoveryRecord[] | undefined;
    setRecoveryRecords(Array.isArray(recoveryData) ? recoveryData : []);
    setRecoveryRecordsTruncated(installsResult.recovery_records_truncated === true);
    setInventory(inventoryData ?? { file_count: 0, total_bytes: 0, files: [] });
    setManagedInstalls(Array.isArray(installData) ? installData : []);
    setModInspection(inspectionData ?? { mod_count: 0, mods: [] });
  }

  async function connectAndDiscover() {
    setBusy("connect");
    setError("");
    setNotice("");
    setPreview(null);
    try {
      const result = await localRequest("/v1/mod-manager/games");
      const discovered = Array.isArray(result.games) ? (result.games as LocalModGame[]) : [];
      setGames(discovered);
      const selected = discovered.find((game) => game.installation_id === selectedInstallation) ?? discovered[0];
      setSelectedInstallation(selected?.installation_id ?? "");
      if (selected) {
        await loadSelectedGame(selected.installation_id);
        setNotice("Connected to the local companion and discovered your Steam library.");
      } else {
        setInventory(null);
        setManagedInstalls([]);
        setRecoveryRecords([]);
        setRecoveryRecordsTruncated(false);
        setNotice("Companion connected, but no Steam installation of 7 Days to Die was found.");
      }
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not connect to the local companion.");
    } finally {
      setBusy("");
    }
  }

  async function selectGame(installationId: string) {
    setSelectedInstallation(installationId);
    setPreview(null);
    setInventory(null);
    setRecoveryRecords([]);
    setRecoveryRecordsTruncated(false);
    setError("");
    if (!installationId) return;
    setBusy("refresh");
    try {
      await loadSelectedGame(installationId);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not load the selected game.");
    } finally {
      setBusy("");
    }
  }

  async function createPreview() {
    if (!selectedInstallation || !modArchive) return;
    setBusy("preview");
    setError("");
    setNotice("");
    setPreview(null);
    try {
      const params = new URLSearchParams({
        installation_id: selectedInstallation,
        overwrite_existing: overwriteExisting ? "true" : "false",
      });
      const result = await localRequest("/v1/mod-manager/plan?" + params.toString(), {
        method: "POST",
        body: modArchive,
        contentType: "application/zip",
      });
      const plan = result.preview as LocalModPreview | undefined;
      if (!plan) throw new Error("The companion did not return an install preview.");
      setPreview(plan);
      setNotice(plan.status === "ready" ? "Preview is ready. Review the file list and backup requirements before installing." : "Installation is blocked. Resolve the conflicts shown below first.");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not preview this ZIP archive.");
    } finally {
      setBusy("");
    }
  }

  async function installArchive() {
    if (!selectedInstallation || !modArchive || preview?.status !== "ready") return;
    const confirmed = window.confirm(
      "Install " + preview.file_count + " file(s) into the selected 7 Days to Die Mods folder? " +
      preview.overwrite_count + " existing file(s) will be backed up outside the game folder."
    );
    if (!confirmed) return;
    setBusy("install");
    setError("");
    setNotice("");
    try {
      const params = new URLSearchParams({
        installation_id: selectedInstallation,
        overwrite_existing: overwriteExisting ? "true" : "false",
      });
      const result = await localRequest("/v1/mod-manager/install?" + params.toString(), {
        method: "POST",
        body: modArchive,
        contentType: "application/zip",
        approval: "INSTALL 7 DAYS TO DIE",
      });
      const installation = result.installation as { install_id?: string; installed_files?: string[] } | undefined;
      setNotice("Installed " + (installation?.installed_files?.length ?? preview.file_count) + " file(s). Install ID: " + (installation?.install_id ?? "saved") + ". Restart the game before testing.");
      setPreview(null);
      setModArchive(null);
      const picker = document.getElementById("lumquo-7dtd-archive") as HTMLInputElement | null;
      if (picker) picker.value = "";
      await loadSelectedGame(selectedInstallation);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Mod installation failed.");
    } finally {
      setBusy("");
    }
  }


  function fillClientManifestFromLocalMods() {
    const mods = modInspection?.mods ?? [];
    if (mods.length === 0) return;
    const draft = createInstalledModManifest(
      mods.map((mod) => ({
        folder: mod.folder,
        name: mod.name,
        version: mod.version,
        metadataStatus: mod.metadata_status,
      })),
    );
    setClientManifestJson(JSON.stringify(draft, null, 2));
    setManifestComparison(null);
    setError("");
    setNotice(
      "Filled the client draft from locally detected ModInfo.xml files. Execution sides remain unknown; review the IDs and versions before comparing.",
    );
  }

  function compareManifests() {
    try {
      const clientManifest: unknown = JSON.parse(clientManifestJson);
      const serverManifest: unknown = JSON.parse(serverManifestJson);
      setManifestComparison(compareModManifests(clientManifest, serverManifest));
      setError("");
    } catch {
      setManifestComparison(null);
      setError("Both manifests must be valid JSON arrays. Check the example format and try again.");
    }
  }

  async function uninstallInstall(install: LocalManagedModInstall) {
    const confirmed = window.confirm(
      "Uninstall this Lumquo-managed mod install (" + install.file_count + " file(s))? " +
      "Original files will be restored from verified backups. Files changed since installation will not be removed."
    );
    if (!confirmed || !selectedInstallation) return;
    setBusy("uninstall:" + install.install_id);
    setError("");
    setNotice("");
    try {
      const result = await localRequest("/v1/mod-manager/uninstall", {
        method: "POST",
        json: { installation_id: selectedInstallation, install_id: install.install_id },
        approval: "UNINSTALL 7 DAYS TO DIE",
      });
      const outcome = result.uninstall as { removed_files?: string[]; restored_files?: number } | undefined;
      setNotice("Uninstalled " + (outcome?.removed_files?.length ?? install.file_count) + " file(s); restored " + (outcome?.restored_files ?? install.backup_count) + " original file(s).");
      await loadSelectedGame(selectedInstallation);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Mod uninstall failed.");
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="mt-4 space-y-3 rounded-xl border border-border bg-background/70 p-3">
      <div>
        <p className="text-xs font-semibold">7 Days to Die · local Steam manager</p>
        <p className="mt-1 text-[11px] leading-5 text-muted-foreground">
          Lumquo connects to a companion running on this PC. ZIP files are sent directly to that local process and are not uploaded to Lumquo's servers.
        </p>
      </div>
      <div className="space-y-2 rounded-lg border border-border p-3">
        <p className="text-xs font-semibold">1. Start the desktop companion</p>
        <p className="text-[11px] leading-5 text-muted-foreground">
          On the PC that runs both Steam and this browser, open PowerShell in a local Lumquo repository checkout (the folder containing integrations). Install the one small credential-store dependency, then run the copied command below. Python 3.10+ is required; no administrator access or cloud device pairing is needed for local 7 Days to Die mod management.
        </p>
        <p className="text-[11px] leading-5 text-muted-foreground">
          Keep the PowerShell window open while using the panel. The companion prints a local-only token once; paste it below. When you click Connect, allow Chrome's local-network permission so this page can reach 127.0.0.1 on this same PC.
        </p>
        <a
          href="https://github.com/genecrausu-crypto/lumquo-ai/blob/feature/project-blueprints-orchestrator/integrations/desktop/README.md"
          target="_blank"
          rel="noreferrer"
          className="inline-flex text-[10px] font-semibold text-primary hover:underline"
        >
          Open Windows setup guide, clone steps and troubleshooting ↗
        </a>
        <code className="block overflow-x-auto rounded-md bg-muted p-2 text-[10px] leading-5">
          python -m pip install keyring
        </code>
        <div className="flex items-start gap-2">
          <code className="min-w-0 flex-1 overflow-x-auto rounded-md bg-muted p-2 text-[10px] leading-5">
            {serveCommand}
          </code>
          <button
            type="button"
            onClick={() => void copyServeCommand()}
            disabled={!appOrigin}
            className="shrink-0 rounded-md border border-border px-2 py-2 text-[10px] font-medium disabled:opacity-50"
          >
            Copy
          </button>
        </div>
        <label className="block space-y-1 text-xs">
          <span>Local companion token (shown once when it starts)</span>
          <Input
            type="password"
            autoComplete="off"
            value={localToken}
            onChange={(event) => setLocalToken(event.target.value)}
            placeholder="Paste the local-only token"
            className="text-xs"
          />
        </label>
        <button
          type="button"
          disabled={busy !== "" || localToken.trim().length < 24}
          onClick={() => void connectAndDiscover()}
          className="w-full rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50"
        >
          {busy === "connect" ? "Connecting…" : "Connect and find my Steam games"}
        </button>
      </div>

      {games.length > 0 && (
        <div className="space-y-3">
          <label className="block space-y-1 text-xs">
            <span>Detected Steam installation</span>
            <select
              value={selectedInstallation}
              onChange={(event) => void selectGame(event.target.value)}
              disabled={busy !== ""}
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs"
            >
              {games.map((game) => (
                <option key={game.installation_id} value={game.installation_id}>
                  {game.name} · {game.mods_directory_exists ? "Mods folder exists" : "Mods folder will be created"}
                </option>
              ))}
            </select>
          </label>

          {modInspection && (
            <div className="space-y-2 rounded-lg border border-border p-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold">Installed mod details</p>
                <span className="text-[10px] text-muted-foreground">{modInspection.mod_count} detected</span>
              </div>
              {modInspection.mods.length ? modInspection.mods.map((mod) => {
                const dependencyReport = dependencyReportsByFolder.get(mod.folder);
                return (
                  <div key={mod.folder} className="space-y-1 rounded-md bg-muted/40 p-2">
                    <div className="flex items-start justify-between gap-2">
                      <p className="min-w-0 break-words text-xs font-semibold">{mod.display_name || mod.name}</p>
                      <span className="shrink-0 rounded bg-background px-1.5 py-0.5 text-[9px] text-muted-foreground">{mod.version || "Version unknown"}</span>
                    </div>
                    <p className="text-[10px] text-muted-foreground">{mod.author ? "By " + mod.author + " · " : ""}{mod.folder}</p>
                    {mod.description && <p className="line-clamp-3 whitespace-pre-wrap text-[10px] leading-4 text-muted-foreground">{mod.description}</p>}
                    {dependencyReport && (
                      <div className="space-y-1 rounded bg-background/70 p-2">
                        <p className={cn(
                          "text-[10px] font-medium",
                          dependencyReport.status === "warning"
                            ? "text-amber-600"
                            : dependencyReport.status === "resolved"
                              ? "text-emerald-600"
                              : "text-muted-foreground",
                        )}>
                          {dependencyReport.message}
                        </p>
                        {dependencyReport.dependencies.map((dependency, index) => (
                          <p key={dependency.name + ":" + index} className="text-[10px] leading-4 text-muted-foreground">
                            {dependency.status === "found"
                              ? "Detected " + dependency.name + " in " + dependency.matchedFolder
                              : dependency.status === "ambiguous"
                                ? "Multiple installed mods match " + dependency.name + "; verify manually."
                                : "Not detected locally: " + dependency.name}
                            {dependency.declaredVersion
                              ? " · Declared version " + dependency.declaredVersion + " (not verified)"
                              : ""}
                          </p>
                        ))}
                      </div>
                    )}
                    {mod.warnings.map((warning) => <p key={warning} className="text-[10px] leading-4 text-amber-600">{warning}</p>)}
                  </div>
                );
              }) : <p className="text-[10px] text-muted-foreground">No root-level ModInfo.xml files were found. Check that each mod is extracted into its own folder under Mods.</p>}
              <p className="text-[9px] leading-4 text-muted-foreground">Dependency names are matched case-insensitively against detected mod folders, internal names and display names. Declared version values are shown but not interpreted. This is not a security scan or confirmation of game-version or multiplayer compatibility.</p>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-lg border border-border p-2">
              <p className="text-lg font-semibold tabular-nums">{inventory?.file_count ?? "—"}</p>
              <p className="text-[10px] text-muted-foreground">Files in Mods</p>
            </div>
            <div className="rounded-lg border border-border p-2">
              <p className="text-lg font-semibold tabular-nums">{formatLocalBytes(inventory?.total_bytes ?? 0)}</p>
              <p className="text-[10px] text-muted-foreground">Current mod files</p>
            </div>
          </div>

          <div className="space-y-2 rounded-lg border border-border p-3">
            <div>
              <p className="text-xs font-semibold">2. Find 7 Days to Die mods</p>
              <p className="mt-1 text-[11px] leading-5 text-muted-foreground">
                Browse known community sources, download a mod ZIP manually, then inspect it below. Lumquo does not scrape pages, auto-download files, or redistribute mod archives.
              </p>
            </div>
            <div className="space-y-2">
              {GAME_MOD_SOURCES.map((source) => (
                <div key={source.id} className="rounded-lg border border-border/70 bg-background p-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold">{source.name}</p>
                      <p className="mt-1 text-[10px] leading-4 text-muted-foreground">{source.description}</p>
                    </div>
                    <span className="shrink-0 rounded-full bg-muted px-2 py-1 text-[9px] font-medium text-muted-foreground">{source.label}</span>
                  </div>
                  <a href={source.url} target="_blank" rel="noreferrer" className="mt-2 inline-flex text-[10px] font-semibold text-primary hover:underline">
                    Open source ↗
                  </a>
                </div>
              ))}
            </div>
            <p className="text-[10px] leading-4 text-muted-foreground">
              Check each author's latest game-version support, dependencies, client/server requirements and license. These are discovery links, not endorsements or automatic compatibility checks.
            </p>
          </div>

          <div className="space-y-2 rounded-lg border border-border p-3">
            <div>
              <p className="text-xs font-semibold">3. Preview a mod ZIP</p>
              <p className="mt-1 text-[11px] text-muted-foreground">
                Select a ZIP downloaded from a trusted source. Lumquo detects each mod using its ModInfo.xml and places it under the game's Mods folder.
              </p>
            </div>
            <input
              id="lumquo-7dtd-archive"
              type="file"
              accept=".zip,application/zip"
              onChange={(event) => {
                setModArchive(event.target.files?.[0] ?? null);
                setPreview(null);
                setError("");
              }}
              className="block w-full text-xs text-muted-foreground file:mr-3 file:rounded-md file:border-0 file:bg-muted file:px-3 file:py-2 file:text-xs file:font-medium file:text-foreground"
            />
            <label className="flex items-start gap-2 text-[11px] text-muted-foreground">
              <input
                type="checkbox"
                checked={overwriteExisting}
                onChange={(event) => {
                  setOverwriteExisting(event.target.checked);
                  setPreview(null);
                }}
                className="mt-0.5"
              />
              Back up and replace matching existing mod files (only when the preview identifies them).
            </label>
            <button
              type="button"
              disabled={busy !== "" || !modArchive || !selectedInstallation}
              onClick={() => void createPreview()}
              className="w-full rounded-lg border border-border px-3 py-2 text-xs font-semibold hover:bg-accent disabled:opacity-50"
            >
              {busy === "preview" ? "Inspecting ZIP…" : "Preview installation"}
            </button>
          </div>

          {preview && (
            <div className="space-y-2 rounded-lg border border-border p-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold">Installation plan</p>
                <span className={cn("rounded-full px-2 py-1 text-[10px] font-semibold", preview.status === "ready" ? "bg-emerald-500/10 text-emerald-600" : "bg-destructive/10 text-destructive")}>
                  {preview.status === "ready" ? "Ready" : "Blocked"}
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground">
                {preview.file_count} files · {formatLocalBytes(preview.total_bytes)} · {preview.overwrite_count} replacements · {preview.mod_folders.length} mod folder(s)
              </p>
              {(preview.archive_mods ?? []).length > 0 && (
                <div className="space-y-2 rounded-md border border-border bg-background p-2">
                  <div>
                    <p className="text-[11px] font-semibold">Metadata detected in ZIP</p>
                    <p className="text-[10px] leading-4 text-muted-foreground">
                      Untrusted ModInfo.xml display data only. Dependency names and versions are not validated against your installed mods or the game.
                    </p>
                  </div>
                  {(preview.archive_mods ?? []).slice(0, 20).map((mod) => (
                    <div key={mod.folder} className="space-y-1 border-t border-border pt-2">
                      <p className="text-[10px] font-semibold">
                        {mod.display_name || mod.name || mod.folder}
                        <span className="ml-1 font-normal text-muted-foreground">· {mod.version || "Version not declared"}</span>
                      </p>
                      <p className="text-[10px] text-muted-foreground">{mod.folder}{mod.author ? " · " + mod.author : ""}</p>
                      {mod.dependencies.length > 0 ? (
                        <p className="text-[10px] leading-4 text-muted-foreground">
                          Declares: {mod.dependencies.map((dependency) => dependency.name + (dependency.version ? " " + dependency.version : "")).join(", ")}
                        </p>
                      ) : (
                        <p className="text-[10px] leading-4 text-muted-foreground">
                          No dependency declarations found; this does not prove the mod has no requirements.
                        </p>
                      )}
                      {archiveDependencyReportsByFolder.get(mod.folder)?.dependencies.map((dependency, index) => (
                        <p key={mod.folder + ":dependency:" + index} className="text-[10px] leading-4 text-muted-foreground">
                          {dependency.status === "found_installed"
                            ? "Dependency already detected in installed mods: " + dependency.matchedFolder
                            : dependency.status === "found_in_archive"
                              ? "Dependency included in this ZIP: " + dependency.matchedFolder
                              : dependency.status === "ambiguous"
                                ? "Dependency match is ambiguous; check installed and ZIP mod names: " + dependency.name
                                : "Dependency not detected in installed mods or this ZIP: " + dependency.name}
                        </p>
                      ))}
                      {archiveDependencyReportsByFolder.get(mod.folder)?.status === "resolved" && (
                        <p className="text-[10px] leading-4 text-emerald-600">All declared dependency names were found. Version requirements remain unverified.</p>
                      )}
                      {archiveDependencyReportsByFolder.get(mod.folder)?.status === "warning" && (
                        <p className="text-[10px] leading-4 text-amber-600">One or more declared dependencies need manual review before installation.</p>
                      )}
                      {mod.warnings.map((warning, index) => (
                        <p key={mod.folder + ":warning:" + index} className="text-[10px] leading-4 text-amber-600">{warning}</p>
                      ))}
                      {mod.metadata_status === "unknown" && (
                        <p className="text-[10px] leading-4 text-amber-600">Metadata could not be verified; review this mod manually before installing.</p>
                      )}
                    </div>
                  ))}
                  {(preview.archive_mods ?? []).length > 20 && (
                    <p className="text-[10px] text-muted-foreground">Showing 20 of {(preview.archive_mods ?? []).length} inspected mod metadata entries.</p>
                  )}
                  {preview.archive_mod_metadata_truncated && (
                    <p className="text-[10px] text-amber-600">Metadata inspection was capped at 200 mods. The archive may contain additional mod folders.</p>
                  )}
                </div>
              )}
              <div className="max-h-44 space-y-1 overflow-y-auto rounded-md bg-muted/50 p-2">
                {preview.files.slice(0, 60).map((file) => (
                  <div key={file.path} className="flex items-start justify-between gap-2 text-[10px]">
                    <span className="min-w-0 break-all">{file.path}</span>
                    <span className="shrink-0 text-muted-foreground">
                      {file.backup_required ? "Backup" : file.operation} · {formatLocalBytes(file.size_bytes)}
                    </span>
                  </div>
                ))}
                {preview.files.length > 60 && <p className="text-[10px] text-muted-foreground">And {preview.files.length - 60} more file(s).</p>}
              </div>
              {preview.conflicts.length > 0 && (
                <div className="space-y-1 text-[11px] text-destructive">
                  <p className="font-semibold">Conflicts</p>
                  {preview.conflicts.slice(0, 10).map((conflict) => <p key={conflict} className="break-all">{conflict}</p>)}
                </div>
              )}
              {preview.ignored_entries.length > 0 && (
                <details className="text-[11px] text-muted-foreground">
                  <summary className="cursor-pointer">Excluded archive entries ({preview.ignored_entries.length})</summary>
                  <div className="mt-1 max-h-24 overflow-y-auto break-all">{preview.ignored_entries.slice(0, 30).join(", ")}</div>
                </details>
              )}
              <button
                type="button"
                disabled={busy !== "" || preview.status !== "ready"}
                onClick={() => void installArchive()}
                className="w-full rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50"
              >
                {busy === "install" ? "Installing and verifying…" : "Approve and install mod"}
              </button>
            </div>
          )}

          <div className="space-y-2 border-t border-border pt-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold">3. Lumquo-managed installs</p>
              <button
                type="button"
                disabled={busy !== ""}
                onClick={() => void selectGame(selectedInstallation)}
                className="text-[11px] text-primary disabled:opacity-50"
              >
                Refresh
              </button>
            </div>
            <div className="space-y-3 rounded-lg border border-border p-3">
              <div>
                <p className="text-xs font-semibold">4. Compare multiplayer mod lists</p>
                <p className="mt-1 text-[11px] leading-5 text-muted-foreground">Paste the mod manifests supplied by the client and server. This is an offline comparison only; Lumquo does not connect to or inspect a live server.</p>
              </div>
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="lumquo-client-mod-manifest" className="text-[11px] font-medium">Client manifest (JSON array)</label>
                  <button
                    type="button"
                    disabled={busy !== "" || !modInspection || modInspection.mods.length === 0}
                    onClick={fillClientManifestFromLocalMods}
                    className="text-[10px] font-medium text-primary disabled:opacity-50"
                  >
                    Use detected local mods
                  </button>
                </div>
                <textarea id="lumquo-client-mod-manifest" value={clientManifestJson} onChange={(event) => { setClientManifestJson(event.target.value); setManifestComparison(null); }} placeholder={'[{"modId":"ExampleMod","version":"1.0.0","executionSide":"unknown"}]'} rows={4} spellCheck={false} className="w-full rounded-lg border border-border bg-background p-2 font-mono text-[10px] leading-5" />
              </div>
              <label className="block space-y-1 text-[11px]">
                <span className="font-medium">Server manifest (JSON array)</span>
                <textarea value={serverManifestJson} onChange={(event) => { setServerManifestJson(event.target.value); setManifestComparison(null); }} placeholder={'[{"modId":"ExampleMod","version":"1.0.0","executionSide":"both"}]'} rows={4} spellCheck={false} className="w-full rounded-lg border border-border bg-background p-2 font-mono text-[10px] leading-5" />
              </label>
              <p className="text-[10px] leading-4 text-muted-foreground">Each entry needs modId, version and executionSide: client, server, both or unknown. Each list is limited to 2,000 entries. The local draft includes only detected root-level ModInfo.xml files; execution side stays unknown and you should review all values before comparison.</p>
              <button type="button" disabled={!clientManifestJson.trim() || !serverManifestJson.trim()} onClick={compareManifests} className="w-full rounded-lg border border-border px-3 py-2 text-xs font-semibold hover:bg-accent disabled:opacity-50">Compare manifests</button>
              {manifestComparison && (
                <div className="space-y-2 rounded-md bg-muted/50 p-2 text-[11px]">
                  <p className="font-semibold">{manifestComparison.status === "matched" ? "Declared mod lists match" : manifestComparison.status === "warning" ? "Compatibility warning — review metadata" : manifestComparison.status === "invalid" ? "Manifest validation failed" : "Mod list differences found"}</p>
                  {manifestComparison.reasons.map((reason) => <p key={reason} className="text-muted-foreground">{reason}</p>)}
                  {manifestComparison.missingOnClient.length > 0 && <p><span className="font-semibold">Missing on client:</span> {manifestComparison.missingOnClient.join(", ")}</p>}
                  {manifestComparison.missingOnServer.length > 0 && <p><span className="font-semibold">Missing on server:</span> {manifestComparison.missingOnServer.join(", ")}</p>}
                  {manifestComparison.versionMismatches.length > 0 && <div><p className="font-semibold">Version mismatches</p>{manifestComparison.versionMismatches.map((item) => <p key={item.modId}>{item.modId}: client {item.clientVersion} / server {item.serverVersion}</p>)}</div>}
                  {manifestComparison.unknownVersion.length > 0 && <p><span className="font-semibold">Version not verified:</span> {manifestComparison.unknownVersion.join(", ")}</p>}
                  {manifestComparison.unknownSide.length > 0 && <p><span className="font-semibold">Unknown execution side:</span> {manifestComparison.unknownSide.join(", ")}</p>}
                  {manifestComparison.sideMismatches.length > 0 && <div><p className="font-semibold">Execution-side declarations differ</p>{manifestComparison.sideMismatches.map((item) => <p key={item.modId}>{item.modId}: client {item.clientSide} / server {item.serverSide}</p>)}</div>}
                </div>
              )}
            </div>

            {recoveryRecords.length > 0 && (
              <div role="alert" className="space-y-2 rounded-lg border border-amber-500/40 bg-amber-500/5 p-3">
                <p className="text-xs font-semibold text-amber-700 dark:text-amber-300">A previous mod operation needs manual recovery</p>
                <p className="text-[11px] leading-5 text-muted-foreground">
                  Automatic rollback did not finish. Lumquo has recorded the affected file names, but it does not provide automatic recovery yet. Keep the companion's local install-state and backups folders intact. Do not retry installation or uninstall these records until the files have been reviewed.
                </p>
                {recoveryRecords.map((record) => (
                  <div key={record.install_id + ":" + record.recovery_type} className="rounded-md border border-amber-500/20 p-2">
                    <p className="text-[11px] font-medium">
                      {record.recovery_type === "install" ? "Install rollback incomplete" : "Uninstall rollback incomplete"}
                    </p>
                    <code className="block break-all text-[9px] text-muted-foreground">{record.install_id}</code>
                    {record.status === "record_unreadable" ? (
                      <p className="text-[10px] text-muted-foreground">The local recovery record is unreadable or unsafe. Preserve it and the backup folder for manual review.</p>
                    ) : (
                      <>
                        <p className="text-[10px] text-muted-foreground">{record.failed_file_count ?? "Unknown"} affected file(s)</p>
                        {record.failed_files.length > 0 && <p className="break-all text-[10px] text-muted-foreground">Files: {record.failed_files.join(", ")}</p>}
                        {record.failed_files_truncated && <p className="text-[10px] text-muted-foreground">Only the first 10 safe file names are shown.</p>}
                      </>
                    )}
                  </div>
                ))}
                {recoveryRecordsTruncated && <p className="text-[10px] text-muted-foreground">More recovery records exist; only the first 50 are shown.</p>}
              </div>
            )}

            {managedInstalls.length > 0 ? managedInstalls.map((install) => (
              <div key={install.install_id} className="space-y-2 rounded-lg border border-border p-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-medium">{install.mod_folders.join(", ") || "Managed mod install"}</p>
                    <p className="text-[10px] text-muted-foreground">{install.file_count} files · {install.backup_count} backup(s)</p>
                    <code className="block break-all text-[9px] text-muted-foreground">{install.install_id}</code>
                  </div>
                  <button
                    type="button"
                    disabled={busy !== ""}
                    onClick={() => void uninstallInstall(install)}
                    className="shrink-0 rounded-md border border-destructive/30 px-2 py-1 text-[10px] font-medium text-destructive disabled:opacity-50"
                  >
                    {busy === "uninstall:" + install.install_id ? "Working…" : "Uninstall"}
                  </button>
                </div>
              </div>
            )) : <p className="text-[11px] text-muted-foreground">No active Lumquo-managed installs for this game.</p>}
          </div>

          {inventory?.files?.length ? (
            <details className="text-[11px] text-muted-foreground">
              <summary className="cursor-pointer">View current Mods folder files ({inventory.file_count})</summary>
              <div className="mt-2 max-h-36 space-y-1 overflow-y-auto break-all rounded-md bg-muted/50 p-2">
                {inventory.files.slice(0, 100).map((file) => <p key={file.path}>{file.path}</p>)}
                {inventory.file_count > 100 && <p>Showing first 100 files.</p>}
              </div>
            </details>
          ) : null}
        </div>
      )}

      {busy === "refresh" && <p className="text-[11px] text-muted-foreground">Loading local game details…</p>}
      {notice && <p role="status" className="text-[11px] text-emerald-600">{notice}</p>}
      {error && <p role="alert" className="text-[11px] text-destructive">{error}</p>}
      <p className="text-[10px] leading-5 text-muted-foreground">
        The cloud app cannot access your PC's files. This local bridge exposes only the Steam-detected 7 Days to Die Mods folder. ZIP installation is for manual mod archives; Steam Workshop subscription management and real multiplayer compatibility checks are separate work.
      </p>
    </div>
  );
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
                  ) : item.id === "game-mod-manager" ? (
                    <GameModManagerPanel />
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
