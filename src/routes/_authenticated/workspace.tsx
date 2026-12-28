import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { ArrowLeft, Bot, CheckCircle2, Clock3, Plus, RefreshCw, Sparkles, Workflow } from "lucide-react";
import { LumquoMark } from "@/components/lumquo-logo";
import { AIAvatar } from "@/components/ai-avatar";
import { getProjectBlueprint, instantiateProjectBlueprint, PROJECT_BLUEPRINTS, type BlueprintSpecialistRole, type ProjectBlueprintId } from "@/lib/project-blueprints";
import { buildProjectExecutionPlan, getProjectTaskReadiness } from "@/lib/project-task-readiness";
import { groupProjectArtifacts } from "@/lib/project-artifacts";
import { createProjectSourceZip } from "@/lib/project-source-export";
import { collectAvailableShortSceneVisuals, createShortFactoryPackageZip } from "@/lib/short-factory-package";
import { PROJECT_ARTIFACT_UPLOAD_ACCEPT } from "@/lib/project-artifact-upload";
import {
  prepareProjectArtifactUpload,
  discardProjectArtifactUpload,
} from "@/lib/project-artifact-uploads.functions";
import { getCapabilityCounts, LUMQUO_CAPABILITIES } from "@/lib/capability-registry";
import { deliverFile } from "@/lib/download";
import { createShortManifest, createShortSrt, exportFileBaseName, latestSceneAssets, splitShortScenes } from "@/lib/shorts-export";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { ensureThread } from "@/lib/chat-history";
import { createVideo } from "@/lib/videos.functions";
import { PROJECT_EXECUTION_MODES, type ProjectExecutionMode } from "@/lib/project-execution-mode";
import { evaluateProjectExecutionGate } from "@/lib/project-execution-gate";
import type { ProjectExecutionSessionProgress } from "@/lib/project-execution-session-status";

type Project = {
  id: string;
  title: string;
  description: string;
  status: "active" | "archived";
  metadata?: {
    style_guide?: string;
    target_platform?: string;
    success_criteria?: string;
    constraints?: string;
    blueprint_id?: ProjectBlueprintId;
    short_script?: string;
    short_visual_style?: "storybook-3d" | "illustrated" | "paper" | "clay" | "motion";
    execution_mode?: ProjectExecutionMode;
  };
  created_at: string;
  updated_at: string;
};

type Task = {
  id: string;
  project_id: string;
  title: string;
  description: string;
  status: "queued" | "claimed" | "in_progress" | "blocked" | "review" | "completed" | "cancelled";
  assigned_to: string;
  priority: number;
  lease_owner?: string | null;
  lease_expires_at?: string | null;
  input: Record<string, unknown>;
  output: Record<string, unknown>;
  created_at: string;
  updated_at: string;
};

type ProjectFile = {
  id: string;
  project_id: string;
  task_id: string;
  path: string;
  content: string;
  version: number;
  is_current: boolean;
  created_at: string;
};
type ProjectArtifact = {
  id: string;
  project_id: string;
  task_id: string | null;
  name: string;
  kind: "source" | "document" | "image" | "video" | "audio" | "build" | "other";
  media_type: string | null;
  external_url: string | null;
  signed_url: string | null;
  version: number;
  checksum: string | null;
  created_by: string;
  metadata: Record<string, unknown>;
  created_at: string;
};
type TaskDependency = { project_id: string; task_id: string; depends_on_task_id: string; created_at: string };

type ExecutionSession = {
  id: string;
  project_id: string;
  status: "running" | "paused_testing" | "paused_approval" | "completed" | "cancelled" | "failed";
  execution_mode: ProjectExecutionMode;
  checkpoint: "routine" | "milestone";
  plan_snapshot: Record<string, unknown>;
  planned_task_ids: string[];
  current_wave: string[];
  checkpoint_acknowledged_at: string | null;
  checkpoint_summary: string | null;
  created_at: string;
  updated_at: string;
  finished_at: string | null;
};
type ExecutionSessionEvent = {
  id: string;
  session_id: string;
  project_id: string;
  user_id: string;
  event_type: string;
  payload: Record<string, unknown>;
  created_at: string;
};
type TaskEvent = {
  id: string;
  project_id: string;
  task_id: string;
  actor: "lumquo" | "chatgpt" | "browser" | "human" | "system";
  event_type: string;
  payload: Record<string, unknown>;
  created_at: string;
};
type ProjectHistoryEvent = {
  id: string;
  project_id: string;
  user_id: string;
  actor: "human" | "system";
  event_type: string;
  payload: Record<string, unknown>;
  created_at: string;
};
type ProjectActivityEvent =
  | (TaskEvent & { scope: "task" })
  | (ProjectHistoryEvent & { task_id: null; scope: "project" });
type ProjectRequirement = {
  id: string;
  project_id: string;
  user_id: string;
  title: string;
  description: string;
  category: "functional" | "non_functional" | "technical" | "design" | "security" | "accessibility" | "performance" | "content" | "constraint";
  priority: "must" | "should" | "could" | "wont";
  status: "proposed" | "accepted" | "in_progress" | "satisfied" | "rejected" | "deferred";
  acceptance_criteria: string[];
  created_by: string;
  created_at: string;
  updated_at: string;
};
type ProjectDecision = {
  id: string;
  project_id: string;
  user_id: string;
  title: string;
  decision: string;
  rationale: string;
  alternatives: string[];
  supersedes_id: string | null;
  created_by: string;
  created_at: string;
};
type WorkspaceData = {
  projects: Project[];
  tasks: Task[];
  files: ProjectFile[];
  artifacts: ProjectArtifact[];
  dependencies: TaskDependency[];
  events: TaskEvent[];
  projectHistory: ProjectHistoryEvent[];
  requirements: ProjectRequirement[];
  decisions: ProjectDecision[];
  executionSessions?: ExecutionSession[];
  executionSessionEvents?: ExecutionSessionEvent[];
  executionSessionsReady?: boolean;
  executionSessionProgress?: ProjectExecutionSessionProgress;
  requirementsReady?: boolean;
  project?: Project;
};

export const Route = createFileRoute("/_authenticated/workspace")({
  head: () => ({ meta: [{ title: "Studio workspace — Lumquo AI" }] }),
  component: SharedWorkspace,
});

function statusLabel(status: Task["status"]) {
  return status.replaceAll("_", " ");
}

function executionSessionNextActionLabel(action: ProjectExecutionSessionProgress["next_action"]) {
  const labels: Record<ProjectExecutionSessionProgress["next_action"], string> = {
    session_not_running: "Session is paused or finished.",
    owner_intervention_required: "Owner intervention is needed before this plan can continue.",
    claim_next_chatgpt_task: "An eligible task is ready for ChatGPT.",
    wait_for_active_task: "Waiting for an active task or lease to finish.",
    wait_for_other_executor: "Waiting for a task assigned to another executor.",
    owner_review_required: "A completed result is waiting for your review.",
    inspect_remaining_plan: "Inspect remaining tasks and their dependencies.",
  };
  return labels[action];
}

function taskEventLabel(eventType: string) {
  const labels: Record<string, string> = {
    created: "Task created",
    claimed: "Task claimed",
    result_submitted: "Result submitted",
    status_changed: "Status changed",
    dependency_added: "Dependency added",
    artifact_added: "Artifact added",
    note: "Note added",
    reviewed: "Task reviewed",
    failed: "Task failed",
    cancelled: "Task cancelled",
  };
  return labels[eventType] ?? eventType.replaceAll("_", " ");
}

function projectEventLabel(eventType: string) {
  const labels: Record<string, string> = {
    created: "Project created",
    memory_updated: "Project memory updated",
    updated: "Project details updated",
    archived: "Project archived",
    restored: "Project restored",
  };
  return labels[eventType] ?? eventType.replaceAll("_", " ");
}

function taskActorLabel(actor: TaskEvent["actor"] | ProjectHistoryEvent["actor"]) {
  return actor === "human" ? "You" : actor === "chatgpt" ? "ChatGPT" : actor === "lumquo" ? "Lumquo" : actor === "browser" ? "Browser" : "System";
}

function SharedWorkspace() {
  const navigate = useNavigate();
  const createStoryboardVideo = useServerFn(createVideo);
  const prepareArtifactUpload = useServerFn(prepareProjectArtifactUpload);
  const discardArtifactUpload = useServerFn(discardProjectArtifactUpload);
  const [projects, setProjects] = useState<Project[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [files, setFiles] = useState<ProjectFile[]>([]);
  const [restoringFileId, setRestoringFileId] = useState<string | null>(null);
  const [exportingProjectFiles, setExportingProjectFiles] = useState(false);
  const [exportingShortPackage, setExportingShortPackage] = useState(false);
  const [compareFileRevisionId, setCompareFileRevisionId] = useState<string | null>(null);
  const [artifacts, setArtifacts] = useState<ProjectArtifact[]>([]);
  const [dependencies, setDependencies] = useState<TaskDependency[]>([]);
  const [events, setEvents] = useState<TaskEvent[]>([]);
  const [projectHistory, setProjectHistory] = useState<ProjectHistoryEvent[]>([]);
  const [requirements, setRequirements] = useState<ProjectRequirement[]>([]);
  const [decisions, setDecisions] = useState<ProjectDecision[]>([]);
  const [executionSessions, setExecutionSessions] = useState<ExecutionSession[]>([]);
  const [executionSessionEvents, setExecutionSessionEvents] = useState<ExecutionSessionEvent[]>([]);
  const [executionSessionProgress, setExecutionSessionProgress] = useState<ProjectExecutionSessionProgress | null>(null);
  const [executionSessionProgressLoading, setExecutionSessionProgressLoading] = useState(false);
  const [executionSessionProgressError, setExecutionSessionProgressError] = useState("");
  const [executionSessionsReady, setExecutionSessionsReady] = useState(true);
  const [requirementsReady, setRequirementsReady] = useState(true);
  const [requirementTitle, setRequirementTitle] = useState("");
  const [requirementDescription, setRequirementDescription] = useState("");
  const [requirementCategory, setRequirementCategory] = useState<ProjectRequirement["category"]>("functional");
  const [requirementPriority, setRequirementPriority] = useState<ProjectRequirement["priority"]>("should");
  const [requirementCriteria, setRequirementCriteria] = useState("");
  const [decisionTitle, setDecisionTitle] = useState("");
  const [decisionText, setDecisionText] = useState("");
  const [decisionRationale, setDecisionRationale] = useState("");
  const [decisionAlternatives, setDecisionAlternatives] = useState("");
  const [supersedesDecisionId, setSupersedesDecisionId] = useState("");
  const [artifactName, setArtifactName] = useState("");
  const [artifactUrl, setArtifactUrl] = useState("");
  const [artifactKind, setArtifactKind] = useState<ProjectArtifact["kind"]>("other");
  const [artifactSaved, setArtifactSaved] = useState(false);
  const [selectedProjectId, setSelectedProjectId] = useState("");
  const [projectTitle, setProjectTitle] = useState("");
  const [projectDescription, setProjectDescription] = useState("");
  const [memoryTitle, setMemoryTitle] = useState("");
  const [memoryBrief, setMemoryBrief] = useState("");
  const [memoryStyleGuide, setMemoryStyleGuide] = useState("");
  const [memoryTargetPlatform, setMemoryTargetPlatform] = useState("");
  const [memorySuccessCriteria, setMemorySuccessCriteria] = useState("");
  const [memoryConstraints, setMemoryConstraints] = useState("");
  const [shortScript, setShortScript] = useState("");
  const [shortVisualStyle, setShortVisualStyle] = useState<"storybook-3d" | "illustrated" | "paper" | "clay" | "motion">("illustrated");
  const [executionMode, setExecutionMode] = useState<ProjectExecutionMode>("approval_checkpoints");
  const [generatingScene, setGeneratingScene] = useState<number | null>(null);
  const [memorySaved, setMemorySaved] = useState(false);
  const memoryProjectIdRef = useRef("");
  const [taskTitle, setTaskTitle] = useState("");
  const [taskDescription, setTaskDescription] = useState("");
  const [assignee, setAssignee] = useState("lumquo");
  const [specialistRole, setSpecialistRole] = useState<BlueprintSpecialistRole>("builder");
  const [priority, setPriority] = useState("3");
  const [outputMode, setOutputMode] = useState<"text" | "code">("text");
  const [blueprintId, setBlueprintId] = useState<ProjectBlueprintId>("youtube_short");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notReady, setNotReady] = useState(false);

  const callApi = useCallback(async (method: "GET" | "POST", body?: Record<string, unknown>) => {
    const { data: sessionData } = await supabase.auth.getSession();
    const token = sessionData.session?.access_token;
    if (!token) throw new Error("Please sign in again.");
    const response = await fetch("/api/agent/workspace", {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const data = await response.json() as WorkspaceData & { error?: string; code?: string };
    if (!response.ok) {
      if (data.code === "WORKSPACE_NOT_READY") setNotReady(true);
      throw new Error(data.error || "The workspace request failed.");
    }
    return data;
  }, []);

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await callApi("GET");
      setProjects(data.projects ?? []);
      setTasks(data.tasks ?? []);
      setFiles(data.files ?? []);
      setArtifacts(data.artifacts ?? []);
      setDependencies(data.dependencies ?? []);
      setEvents(data.events ?? []);
      setProjectHistory(data.projectHistory ?? []);
      setRequirements(data.requirements ?? []);
      setDecisions(data.decisions ?? []);
      setExecutionSessions(data.executionSessions ?? []);
      setExecutionSessionEvents(data.executionSessionEvents ?? []);
      setExecutionSessionsReady(data.executionSessionsReady !== false);
      setRequirementsReady(data.requirementsReady !== false);
      setNotReady(false);
      setSelectedProjectId((current) =>
        data.projects?.some((project) => project.id === current)
          ? current
          : (data.projects?.[0]?.id ?? ""),
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The workspace could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, [callApi]);

  useEffect(() => { void loadWorkspace(); }, [loadWorkspace]);

  const selectedProject = useMemo(
    () => projects.find((project) => project.id === selectedProjectId) ?? null,
    [projects, selectedProjectId],
  );
  const projectTasks = useMemo(
    () => tasks.filter((task) => task.project_id === selectedProjectId),
    [tasks, selectedProjectId],
  );
  const projectFiles = useMemo(
    () => files.filter((file) => file.project_id === selectedProjectId),
    [files, selectedProjectId],
  );
  const currentProjectFiles = useMemo(
    () => projectFiles.filter((file) => file.is_current),
    [projectFiles],
  );
  const projectFilePaths = useMemo(() => {
    const grouped = new Map<string, ProjectFile[]>();
    for (const file of projectFiles) {
      const current = grouped.get(file.path) ?? [];
      current.push(file);
      grouped.set(file.path, current);
    }
    return [...grouped.entries()]
      .map(([path, versions]) => ({
        path,
        versions: versions.sort((left, right) => right.version - left.version),
      }))
      .sort((left, right) => left.path.localeCompare(right.path));
  }, [projectFiles]);
  const projectArtifacts = useMemo(
    () => artifacts.filter((artifact) => artifact.project_id === selectedProjectId),
    [artifacts, selectedProjectId],
  );
  const projectArtifactGroups = useMemo(
    () => groupProjectArtifacts(projectArtifacts),
    [projectArtifacts],
  );
  const projectRequirements = useMemo(
    () => requirements.filter((requirement) => requirement.project_id === selectedProjectId)
      .sort((left, right) => {
        const rank = { must: 0, should: 1, could: 2, wont: 3 };
        return rank[left.priority] - rank[right.priority] || Date.parse(right.updated_at) - Date.parse(left.updated_at);
      }),
    [requirements, selectedProjectId],
  );
  const projectDecisions = useMemo(
    () => decisions.filter((decision) => decision.project_id === selectedProjectId)
      .sort((left, right) => Date.parse(right.created_at) - Date.parse(left.created_at)),
    [decisions, selectedProjectId],
  );
  const projectExecutionSessions = useMemo(
    () => executionSessions.filter((session) => session.project_id === selectedProjectId)
      .sort((left, right) => Date.parse(right.created_at) - Date.parse(left.created_at)),
    [executionSessions, selectedProjectId],
  );
  const currentExecutionSession = projectExecutionSessions[0] ?? null;
  const currentSessionTasks = useMemo(
    () => currentExecutionSession
      ? projectTasks.filter((task) => currentExecutionSession.planned_task_ids.includes(task.id))
      : [],
    [currentExecutionSession, projectTasks],
  );
  const currentWaveTasks = useMemo(
    () => currentExecutionSession
      ? projectTasks.filter((task) => currentExecutionSession.current_wave.includes(task.id))
      : [],
    [currentExecutionSession, projectTasks],
  );
  const currentSessionResolvedCount = currentSessionTasks.filter(
    (task) => task.status === "completed" || task.status === "cancelled",
  ).length;
  const currentSessionProgress = currentSessionTasks.length > 0
    ? Math.round((currentSessionResolvedCount / currentSessionTasks.length) * 100)
    : 0;
  const sessionTaskCount = executionSessionProgress?.planned_task_count ?? currentSessionTasks.length;
  const sessionResolvedCount = executionSessionProgress?.resolved_task_count ?? currentSessionResolvedCount;
  const sessionProgressPercent = sessionTaskCount > 0
    ? Math.round((sessionResolvedCount / sessionTaskCount) * 100)
    : currentSessionProgress;
  const currentSessionEvents = useMemo(
    () => currentExecutionSession
      ? executionSessionEvents.filter((event) => event.session_id === currentExecutionSession.id)
        .sort((left, right) => Date.parse(right.created_at) - Date.parse(left.created_at)).slice(0, 4)
      : [],
    [currentExecutionSession, executionSessionEvents],
  );

  useEffect(() => {
    const sessionId = currentExecutionSession?.id;
    let active = true;
    if (!sessionId) {
      setExecutionSessionProgress(null);
      setExecutionSessionProgressError("");
      setExecutionSessionProgressLoading(false);
      return () => { active = false; };
    }

    setExecutionSessionProgress(null);
    setExecutionSessionProgressLoading(true);
    setExecutionSessionProgressError("");
    void callApi("POST", { action: "get_execution_session_status", session_id: sessionId })
      .then((data) => {
        if (!active) return;
        setExecutionSessionProgress(data.executionSessionProgress ?? null);
      })
      .catch((cause) => {
        if (!active) return;
        setExecutionSessionProgress(null);
        setExecutionSessionProgressError(
          cause instanceof Error ? cause.message : "Session progress is temporarily unavailable.",
        );
      })
      .finally(() => {
        if (active) setExecutionSessionProgressLoading(false);
      });

    return () => { active = false; };
  }, [callApi, currentExecutionSession?.id, currentExecutionSession?.status, currentExecutionSession?.current_wave, tasks, events, executionSessionEvents]);

  const projectDependencies = useMemo(
    () => dependencies.filter((dependency) => dependency.project_id === selectedProjectId),
    [dependencies, selectedProjectId],
  );
  const projectEvents = useMemo<ProjectActivityEvent[]>(
    () => [
      ...events
        .filter((event) => event.project_id === selectedProjectId)
        .map((event) => ({ ...event, scope: "task" as const })),
      ...projectHistory
        .filter((event) => event.project_id === selectedProjectId)
        .map((event) => ({ ...event, task_id: null, scope: "project" as const })),
    ]
      .sort((left, right) => Date.parse(right.created_at) - Date.parse(left.created_at))
      .slice(0, 20),
    [events, projectHistory, selectedProjectId],
  );
  const completedTasks = projectTasks.filter((task) => task.status === "completed").length;
  const projectHasUnfinishedTasks = projectTasks.some((task) => task.status !== "completed" && task.status !== "cancelled");
  const activeTasks = projectTasks.filter((task) => task.status === "claimed" || task.status === "in_progress").length;
  const waitingTasks = projectTasks.filter((task) => task.status === "queued" || task.status === "blocked").length;
  const projectProgress = projectTasks.length > 0 ? Math.round((completedTasks / projectTasks.length) * 100) : 0;
  const executionPlan = useMemo(
    () => buildProjectExecutionPlan(projectTasks, projectDependencies),
    [projectTasks, projectDependencies],
  );
  const effectiveExecutionMode = selectedProject?.metadata?.execution_mode ?? "approval_checkpoints";
  const executionModeLabel = PROJECT_EXECUTION_MODES.find((mode) => mode.id === effectiveExecutionMode)?.label ?? "Pause for my approval";
  const sessionExecutionModeLabel = currentExecutionSession
    ? PROJECT_EXECUTION_MODES.find((mode) => mode.id === currentExecutionSession.execution_mode)?.label ?? "Pause for my approval"
    : executionModeLabel;
  const routineGate = evaluateProjectExecutionGate({ mode: effectiveExecutionMode, checkpoint: "routine" });
  const milestoneGate = evaluateProjectExecutionGate({ mode: effectiveExecutionMode, checkpoint: "milestone" });
  const paidActionGate = evaluateProjectExecutionGate({ mode: effectiveExecutionMode, checkpoint: "routine", risk: "paid" });

  useEffect(() => {
    const nextProjectId = selectedProject?.id ?? "";
    if (memoryProjectIdRef.current === nextProjectId) return;
    memoryProjectIdRef.current = nextProjectId;
    setMemoryTitle(selectedProject?.title ?? "");
    setMemoryBrief(selectedProject?.description ?? "");
    setMemoryStyleGuide(selectedProject?.metadata?.style_guide ?? "");
    setMemoryTargetPlatform(selectedProject?.metadata?.target_platform ?? "");
    setMemorySuccessCriteria(selectedProject?.metadata?.success_criteria ?? "");
    setMemoryConstraints(selectedProject?.metadata?.constraints ?? "");
    setBlueprintId(selectedProject?.metadata?.blueprint_id ?? "youtube_short");
    setShortScript(selectedProject?.metadata?.short_script ?? "");
    setShortVisualStyle(selectedProject?.metadata?.short_visual_style ?? "illustrated");
    setExecutionMode(selectedProject?.metadata?.execution_mode ?? "approval_checkpoints");
    setMemorySaved(false);
  }, [selectedProject]);

  function projectMemoryMetadata() {
    return {
      style_guide: memoryStyleGuide,
      target_platform: memoryTargetPlatform,
      success_criteria: memorySuccessCriteria,
      constraints: memoryConstraints,
      blueprint_id: blueprintId,
      short_script: shortScript,
      short_visual_style: shortVisualStyle,
      execution_mode: executionMode,
    };
  }

  async function saveProjectMemory() {
    if (!selectedProject || selectedProject.status !== "active") return;
    setBusy(true);
    setError("");
    setMemorySaved(false);
    try {
      const result = await callApi("POST", {
        action: "update_project",
        project_id: selectedProject.id,
        title: memoryTitle.trim(),
        description: memoryBrief,
        metadata: projectMemoryMetadata(),
        confirmed: true,
      });
      if (result.project) {
        setProjects((current) => current.map((project) =>
          project.id === result.project?.id ? result.project as Project : project,
        ));
      }
      setMemorySaved(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Project memory could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  async function updateProjectStatus(nextStatus: "active" | "archived") {
    if (!selectedProject || selectedProject.status === nextStatus || busy) return;
    const message = nextStatus === "archived"
      ? "Archive this project? It will become read-only until restored."
      : "Restore this project and allow tasks and artifacts to be added again?";
    if (!window.confirm(message)) return;
    setBusy(true);
    setError("");
    try {
      const result = await callApi("POST", {
        action: "update_project",
        project_id: selectedProject.id,
        title: memoryTitle.trim(),
        description: memoryBrief,
        status: nextStatus,
        metadata: projectMemoryMetadata(),
        confirmed: true,
      });
      if (result.project) {
        setProjects((current) => current.map((project) =>
          project.id === result.project?.id ? result.project as Project : project,
        ));
      }
      setMemorySaved(true);
      await loadWorkspace();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The project status could not be updated.");
    } finally {
      setBusy(false);
    }
  }

  async function startExecutionSession() {
    if (!selectedProject || selectedProject.status !== "active" || busy || !executionSessionsReady || !projectHasUnfinishedTasks) return;
    if (executionPlan.hasCycle || executionPlan.invalid.length > 0) {
      setError("Resolve the dependency cycle or invalid task links before starting an execution session.");
      return;
    }
    const confirmed = window.confirm(
      "Start a persisted execution session for " + selectedProject.title + " using " + executionModeLabel +
      "? This tracks task waves and checkpoints only. It will not start workers, call models, spend credits or publish anything.",
    );
    if (!confirmed) return;
    setBusy(true);
    setError("");
    try {
      await callApi("POST", {
        action: "start_execution_session",
        project_id: selectedProject.id,
        checkpoint: "routine",
        confirmed: true,
      });
      await loadWorkspace();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The execution session could not be started.");
    } finally {
      setBusy(false);
    }
  }

  async function resumeExecutionSession() {
    if (!currentExecutionSession || busy) return;
    let testPassed = false;
    let prompt = "Add a short owner-approval note explaining why this session may continue:";
    if (currentExecutionSession.status === "paused_testing") {
      testPassed = window.confirm("Have you tested the completed milestone and confirmed that it passed?");
      if (!testPassed) return;
      prompt = "Summarize the tests you ran and their successful results:";
    }
    const summary = window.prompt(prompt);
    if (!summary?.trim() || summary.trim().length < 8) return;
    setBusy(true);
    setError("");
    try {
      await callApi("POST", {
        action: "resume_execution_session",
        session_id: currentExecutionSession.id,
        test_passed: testPassed,
        checkpoint_summary: summary.trim(),
        confirmed: true,
      });
      await loadWorkspace();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The execution session could not resume.");
    } finally {
      setBusy(false);
    }
  }

  async function cancelExecutionSession() {
    if (!currentExecutionSession || busy) return;
    if (!window.confirm("Cancel this execution session? Tasks and artifacts are preserved; outstanding leases are released.")) return;
    setBusy(true);
    setError("");
    try {
      await callApi("POST", {
        action: "cancel_execution_session",
        session_id: currentExecutionSession.id,
        confirmed: true,
      });
      await loadWorkspace();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The execution session could not be cancelled.");
    } finally {
      setBusy(false);
    }
  }

  async function openProjectChat() {
    if (!selectedProject) return;
    setBusy(true);
    setError("");
    try {
      const threadId = crypto.randomUUID();
      await ensureThread(threadId, selectedProject.title + " project workspace");
      void navigate({
        to: "/chat/$threadId",
        params: { threadId },
        search: { projectId: selectedProject.id },
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The project chat could not be opened.");
    } finally {
      setBusy(false);
    }
  }

  async function submitProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!projectTitle.trim()) return;
    setBusy(true);
    setError("");
    try {
      await callApi("POST", {
        action: "create_project",
        title: projectTitle.trim(),
        description: projectDescription.trim(),
        confirmed: true,
      });
      setProjectTitle("");
      setProjectDescription("");
      await loadWorkspace();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The project could not be created.");
    } finally {
      setBusy(false);
    }
  }

  async function createRobloxStarter() {
    if (!projectTitle.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      await callApi("POST", {
        action: "create_roblox_starter",
        title: projectTitle.trim(),
        confirmed: true,
      });
      setProjectTitle("");
      setProjectDescription("");
      await loadWorkspace();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The Roblox starter could not be created.");
    } finally {
      setBusy(false);
    }
  }

  async function createShortStoryboardDraft() {
    if (!selectedProject || selectedProject.status !== "active" || !shortScript.trim() || !memorySaved || busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await createStoryboardVideo({
        data: {
          script: shortScript.trim(),
          style: shortVisualStyle,
          projectId: selectedProject.id,
        },
      });
      if (!result.ok) throw new Error(result.error);
      await loadWorkspace();
      if (result.warning) {
        setError(result.warning);
        return;
      }
      void navigate({ to: "/videos" });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The drawn storyboard could not be created.");
    } finally {
      setBusy(false);
    }
  }

  async function generateShortSceneImage(sceneText: string, sceneIndex: number) {
    if (!selectedProject || selectedProject.status !== "active" || !sceneText.trim() || generatingScene !== null) return;
    const prompt = [
      "Create one polished vertical 9:16 visual for scene " + sceneIndex + " of a YouTube Short.",
      "Visual style: " + shortVisualStyle + ".",
      memoryStyleGuide ? "Project style guide: " + memoryStyleGuide : "",
      "Scene narration: " + sceneText,
      "Create a single clear cinematic composition that communicates this scene instantly. Maintain the project's established palette, subject design and visual language. No captions, typography, logos, borders or watermarks.",
    ].filter(Boolean).join("\n\n").slice(0, 1595);
    const visualTask = projectTasks.find((task) =>
      task.title.toLowerCase().includes("produce and review scene visuals"),
    );
    setGeneratingScene(sceneIndex);
    setError("");
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      if (!token) throw new Error("Please sign in again.");
      const response = await fetch("/api/mcp/images/create", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
        body: JSON.stringify({
          prompt,
          confirmed: true,
          projectId: selectedProject.id,
          ...(visualTask ? { taskId: visualTask.id } : {}),
          artifactName: "Scene " + String(sceneIndex).padStart(2, "0") + " visual",
          sceneIndex,
        }),
      });
      const data = await response.json() as {
        error?: string;
        warning?: string;
        image?: { id: string; artifact_id?: string };
      };
      if (!response.ok || !data.image?.id) throw new Error(data.error ?? "Image generation failed.");
      await loadWorkspace();
      if (data.warning) setError(data.warning);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The scene image could not be generated.");
    } finally {
      setGeneratingScene(null);
    }
  }

  async function submitRequirement(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!requirementsReady || !selectedProject || selectedProject.status !== "active" || !requirementTitle.trim()) return;
    setBusy(true);
    setError("");
    try {
      await callApi("POST", {
        action: "create_requirement",
        project_id: selectedProject.id,
        title: requirementTitle.trim(),
        description: requirementDescription.trim(),
        category: requirementCategory,
        priority: requirementPriority,
        acceptance_criteria: requirementCriteria.split(/\r?\n/).map((line) => line.trim()).filter(Boolean),
        confirmed: true,
      });
      setRequirementTitle("");
      setRequirementDescription("");
      setRequirementCriteria("");
      setRequirementCategory("functional");
      setRequirementPriority("should");
      await loadWorkspace();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The requirement could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  async function updateRequirement(
    requirementId: string,
    patch: Pick<ProjectRequirement, "status"> | Pick<ProjectRequirement, "priority">,
  ) {
    if (!requirementsReady || !selectedProject || selectedProject.status !== "active" || busy) return;
    setBusy(true);
    setError("");
    try {
      await callApi("POST", {
        action: "update_requirement",
        requirement_id: requirementId,
        ...patch,
        confirmed: true,
      });
      await loadWorkspace();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The requirement could not be updated.");
    } finally {
      setBusy(false);
    }
  }

  async function submitDecision(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!requirementsReady || !selectedProject || selectedProject.status !== "active" || !decisionTitle.trim() || !decisionText.trim()) return;
    setBusy(true);
    setError("");
    try {
      await callApi("POST", {
        action: "add_decision",
        project_id: selectedProject.id,
        title: decisionTitle.trim(),
        decision: decisionText.trim(),
        rationale: decisionRationale.trim(),
        alternatives: decisionAlternatives.split(/\r?\n/).map((line) => line.trim()).filter(Boolean),
        ...(supersedesDecisionId ? { supersedes_id: supersedesDecisionId } : {}),
        confirmed: true,
      });
      setDecisionTitle("");
      setDecisionText("");
      setDecisionRationale("");
      setDecisionAlternatives("");
      setSupersedesDecisionId("");
      await loadWorkspace();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The decision could not be recorded.");
    } finally {
      setBusy(false);
    }
  }

  async function submitArtifact(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedProject || selectedProject.status !== "active" || !artifactName.trim() || !artifactUrl.trim()) return;
    setBusy(true);
    setError("");
    setArtifactSaved(false);
    try {
      await callApi("POST", {
        action: "add_artifact",
        project_id: selectedProject.id,
        name: artifactName.trim(),
        kind: artifactKind,
        external_url: artifactUrl.trim(),
        confirmed: true,
      });
      setArtifactName("");
      setArtifactUrl("");
      setArtifactKind("other");
      await loadWorkspace();
      setArtifactSaved(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The artifact reference could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  async function submitArtifactFile(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file || !selectedProject || selectedProject.status !== "active") return;

    setBusy(true);
    setError("");
    setArtifactSaved(false);
    let uploadedPath = "";
    try {
      const prepared = await prepareArtifactUpload({
        data: {
          projectId: selectedProject.id,
          fileName: file.name,
          sizeBytes: file.size,
        },
      });
      if (!prepared.ok) throw new Error(prepared.error);
      uploadedPath = prepared.path;

      const { error: uploadError } = await supabase.storage
        .from("agent-project-artifacts")
        .uploadToSignedUrl(prepared.path, prepared.token, file, {
          contentType: prepared.mediaType,
        });
      if (uploadError) throw new Error("The private project file could not be uploaded.");

      await callApi("POST", {
        action: "add_artifact",
        project_id: selectedProject.id,
        name: file.name,
        kind: prepared.kind,
        media_type: prepared.mediaType,
        storage_path: prepared.path,
        size_bytes: file.size,
        confirmed: true,
      });
      uploadedPath = "";
      await loadWorkspace();
      setArtifactSaved(true);
    } catch (cause) {
      if (uploadedPath) {
        try {
          await discardArtifactUpload({ data: { path: uploadedPath } });
        } catch {
          // A failed cleanup is harmless to the project record; the private object remains inaccessible.
        }
      }
      setError(cause instanceof Error ? cause.message : "The private project file could not be saved.");
    } finally {
      input.value = "";
      setBusy(false);
    }
  }

  async function submitTask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedProject || selectedProject.status !== "active" || !selectedProjectId || !taskTitle.trim()) return;
    setBusy(true);
    setError("");
    try {
      const structuredContext = [
        projectRequirements.length
          ? "STRUCTURED REQUIREMENTS:\n" + projectRequirements.map((requirement) =>
              "[" + requirement.priority.toUpperCase() + " / " + requirement.status.toUpperCase() + "] " +
              requirement.title + ": " + requirement.description +
              (requirement.acceptance_criteria.length ? "\nAcceptance: " + requirement.acceptance_criteria.join("; ") : "")
            ).join("\n")
          : "",
        projectDecisions.length
          ? "PROJECT DECISION LOG:\n" + projectDecisions.map((decision) =>
              decision.title + ": " + decision.decision +
              (decision.rationale ? "\nRationale: " + decision.rationale : "")
            ).join("\n")
          : "",
      ].filter(Boolean).join("\n\n");
      await callApi("POST", {
        action: "create_task",
        project_id: selectedProjectId,
        title: taskTitle.trim(),
        description: [taskDescription.trim(), structuredContext].filter(Boolean).join("\\n\\n"),
        assigned_to: assignee,
        specialist_role: specialistRole,
        priority: Number(priority),
        output_mode: assignee === "chatgpt" ? outputMode : "text",
        confirmed: true,
      });
      setTaskTitle("");
      setTaskDescription("");
      setSpecialistRole("builder");
      setOutputMode("text");
      await loadWorkspace();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The task could not be created.");
    } finally {
      setBusy(false);
    }
  }

  async function createBlueprintPlan() {
    if (!selectedProject || selectedProject.status !== "active" || projectTasks.length > 0) return;
    const blueprint = getProjectBlueprint(blueprintId);
    const projectContext = [
      memoryBrief ? "PROJECT BRIEF:\n" + memoryBrief : "",
      memoryTargetPlatform ? "TARGET PLATFORM:\n" + memoryTargetPlatform : "",
      memoryStyleGuide ? "STYLE GUIDE:\n" + memoryStyleGuide : "",
      memorySuccessCriteria ? "SUCCESS CRITERIA:\n" + memorySuccessCriteria : "",
      memoryConstraints ? "CONSTRAINTS AND DECISIONS:\n" + memoryConstraints : "",
      blueprintId === "youtube_short" && shortScript ? "SHORT SCRIPT (one scene per line):\n" + shortScript : "",
      projectRequirements.length
        ? "STRUCTURED REQUIREMENTS (priority/status/acceptance criteria):\n" + projectRequirements.map((requirement) =>
            "[" + requirement.priority.toUpperCase() + " / " + requirement.status.toUpperCase() + "] " +
            requirement.title + ": " + requirement.description +
            (requirement.acceptance_criteria.length ? "\nAcceptance: " + requirement.acceptance_criteria.join("; ") : "")
          ).join("\n")
        : "",
      projectDecisions.length
        ? "PROJECT DECISION LOG (newest first; superseded decisions remain historical):\n" + projectDecisions.map((decision) =>
            decision.title + ": " + decision.decision +
            (decision.rationale ? "\nRationale: " + decision.rationale : "") +
            (decision.supersedes_id ? "\nSupersedes decision: " + decision.supersedes_id : "")
          ).join("\n")
        : "",
      "SELECTED PROJECT TEMPLATE:\n" + blueprint.label,
      blueprintId === "youtube_short" ? "SHORT VISUAL STYLE:\n" + shortVisualStyle : "",
    ].filter(Boolean).join("\n\n");
    const plan = instantiateProjectBlueprint(blueprintId, projectContext);
    setBusy(true);
    setError("");
    try {
      const memoryResponse = await callApi("POST", {
        action: "update_project",
        project_id: selectedProject.id,
        description: memoryBrief,
        metadata: {
          style_guide: memoryStyleGuide,
          target_platform: memoryTargetPlatform,
          success_criteria: memorySuccessCriteria,
          constraints: memoryConstraints,
          blueprint_id: blueprintId,
          short_script: shortScript,
          short_visual_style: shortVisualStyle,
          execution_mode: executionMode,
        },
        confirmed: true,
      });
      if (memoryResponse.project) {
        setProjects((current) => current.map((project) =>
          project.id === memoryResponse.project?.id ? memoryResponse.project as Project : project,
        ));
      }
      setMemorySaved(true);

      await callApi("POST", {
        action: "create_blueprint_plan",
        project_id: selectedProject.id,
        tasks: plan.map((step) => ({
          title: step.title,
          description: step.description,
          assigned_to: step.assigned_to,
          priority: step.priority,
          output_mode: step.output_mode,
          specialist_role: step.specialist_role,
          depends_on: step.dependsOn,
        })),
        confirmed: true,
      });

      await loadWorkspace();
      setError("");
    } catch (cause) {
      const reason = cause instanceof Error ? cause.message : "The starter plan could not be completed.";
      await loadWorkspace();
      setError(
        `${blueprint.label}: the plan uses one database transaction, so task creation cannot leave a partial graph. Refresh the task board before retrying. Project memory remains saved. Last error: ${reason}`,
      );
    } finally {
      setBusy(false);
    }
  }

  async function exportShortFactoryPackage() {
    if (!selectedProject || selectedProject.status !== "active" || !shortScript.trim() || !memorySaved || exportingShortPackage) return;
    setExportingShortPackage(true);
    setError("");
    try {
      const scenes = splitShortScenes(shortScript);
      const sceneAssets = latestSceneAssets(
        projectArtifacts
          .filter((artifact) => artifact.kind === "image" && artifact.metadata?.["status"] === "ready")
          .map((artifact) => ({ ...artifact, metadata: artifact.metadata })),
      ).filter(({ asset, sceneIndex }) => sceneIndex <= scenes.length && Boolean(asset.signed_url));

      const { visuals } = await collectAvailableShortSceneVisuals(
        sceneAssets.map(({ asset, sceneIndex }) => ({
          sceneIndex,
          url: asset.signed_url!,
          contentType: asset.media_type,
        })),
      );

      const archive = createShortFactoryPackageZip({
        projectTitle: selectedProject.title,
        projectId: selectedProject.id,
        script: shortScript,
        visualStyle: shortVisualStyle,
        targetPlatform: memoryTargetPlatform,
        visuals,
      });
      await deliverFile(archive.blob, archive.filename);
      if (archive.missingSceneIndexes.length) {
        setError(
          "Short package exported with " + archive.visualCount +
          " available visuals. Missing or unavailable scene visuals: " +
          archive.missingSceneIndexes.join(", ") + ".",
        );
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The Short Factory package could not be exported.");
    } finally {
      setExportingShortPackage(false);
    }
  }

  async function exportProjectSourceFiles() {
    if (!selectedProject || !currentProjectFiles.length || exportingProjectFiles) return;
    setExportingProjectFiles(true);
    setError("");
    try {
      const archive = createProjectSourceZip({
        projectTitle: selectedProject.title,
        projectId: selectedProject.id,
        files: currentProjectFiles.map((file) => ({
          path: file.path,
          content: file.content,
          version: file.version,
          is_current: file.is_current,
        })),
      });
      await deliverFile(archive.blob, archive.filename);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The project source ZIP could not be created.");
    } finally {
      setExportingProjectFiles(false);
    }
  }

  function downloadProjectFile(path: string, content: string) {
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = path.replaceAll("/", "__");
    anchor.click();
    URL.revokeObjectURL(url);
  }

  async function restoreProjectFile(file: ProjectFile) {
    if (file.is_current || restoringFileId) return;
    const approved = window.confirm(
      "Restore " + file.path + " from version " + file.version + "? This creates a new current version and preserves every existing revision.",
    );
    if (!approved) return;
    setRestoringFileId(file.id);
    setBusy(true);
    setError("");
    try {
      await callApi("POST", {
        action: "restore_project_file",
        file_id: file.id,
        confirmed: true,
      });
      await loadWorkspace();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The project file revision could not be restored.");
    } finally {
      setBusy(false);
      setRestoringFileId(null);
    }
  }

  async function reviewTask(taskId: string, decision: "accept" | "rework") {
    setBusy(true);
    setError("");
    try {
      await callApi("POST", { action: "review_task", task_id: taskId, decision, confirmed: true });
      await loadWorkspace();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The task review could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="min-h-screen bg-background">
      <header className="border-b border-border/70 bg-card/60">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-5 py-4">
          <div className="flex items-center gap-3">
            <LumquoMark className="size-8 text-primary" />
            <div>
              <p className="text-sm font-semibold">Lumquo Studio</p>
              <p className="text-xs text-muted-foreground">Shared AI workspace</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Link to="/chat" className="rounded-lg border border-border px-3 py-2 text-xs font-medium hover:bg-accent">Chat</Link>
            <Link to="/integrations" className="rounded-lg border border-border px-3 py-2 text-xs font-medium hover:bg-accent">Integrations</Link>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-7xl px-5 py-8">
        <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
          <div>
            <Link to="/integrations" className="mb-3 inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground">
              <ArrowLeft className="size-3.5" /> Back to integrations
            </Link>
            <h1 className="text-2xl font-semibold tracking-tight">Your project workspace</h1>
            <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
              Create a project, queue tasks for Lumquo or ChatGPT, and review submitted results in one place.
            </p>
          </div>
          <button type="button" onClick={() => void loadWorkspace()} disabled={loading || busy}
            className="inline-flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-xs font-medium hover:bg-accent disabled:opacity-50">
            <RefreshCw className={`size-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
          </button>
        </div>

        {error && (
          <div role="alert" className="mb-5 rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
            {error}
          </div>
        )}

        {notReady ? (
          <section className="rounded-2xl border border-dashed border-border bg-card/40 p-8 text-center">
            <Workflow className="mx-auto size-9 text-primary" />
            <h2 className="mt-4 text-lg font-semibold">Shared workspace is not deployed yet</h2>
            <p className="mx-auto mt-2 max-w-xl text-sm leading-6 text-muted-foreground">
              The project and task system is in the development branch. Its database migration must be reviewed and enabled before this page can save or load projects.
            </p>
          </section>
        ) : (
          <div className="grid gap-6 lg:grid-cols-[320px_minmax(0,1fr)]">
            <aside className="space-y-5">
              <section className="rounded-2xl border border-border bg-card p-5">
                <div className="mb-4 flex items-center justify-between">
                  <h2 className="text-sm font-semibold">Projects</h2>
                  <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] text-muted-foreground">{projects.length}</span>
                </div>
                {loading ? (
                  <p className="py-4 text-xs text-muted-foreground">Loading projects…</p>
                ) : projects.length ? (
                  <div className="space-y-2">
                    {projects.map((project) => (
                      <button key={project.id} type="button" onClick={() => setSelectedProjectId(project.id)}
                        className={`w-full rounded-xl border p-3 text-left transition-colors ${selectedProjectId === project.id ? "border-primary/40 bg-primary/5" : "border-border hover:bg-accent/60"}`}>
                        <span className="flex items-center justify-between gap-2">
                          <span className="block min-w-0 truncate text-sm font-medium">{project.title}</span>
                          <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[9px] capitalize text-muted-foreground">{project.status}</span>
                        </span>
                        <span className="mt-1 block line-clamp-2 text-[11px] leading-4 text-muted-foreground">{project.description || "No description"}</span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="py-3 text-xs leading-5 text-muted-foreground">No projects yet. Create one below to start coordinating work.</p>
                )}

                <form onSubmit={submitProject} className="mt-5 space-y-2 border-t border-border pt-4">
                  <label className="block text-xs font-medium" htmlFor="project-title">New project</label>
                  <input id="project-title" value={projectTitle} onChange={(event) => setProjectTitle(event.target.value)}
                    placeholder="e.g. Open-world survival game" maxLength={160} required
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none focus:border-primary" />
                  <textarea value={projectDescription} onChange={(event) => setProjectDescription(event.target.value)}
                    placeholder="What are we creating?" rows={3} maxLength={8000}
                    className="w-full resize-y rounded-lg border border-border bg-background px-3 py-2 text-xs outline-none focus:border-primary" />
                  <button type="submit" disabled={busy || !projectTitle.trim()}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50">
                    <Plus className="size-3.5" /> Create project
                  </button>
                  <button type="button" onClick={() => void createRobloxStarter()} disabled={busy || !projectTitle.trim()}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-border px-3 py-2 text-xs font-semibold text-foreground disabled:opacity-50">
                    <Sparkles className="size-3.5" /> Create Roblox obby starter
                  </button>
                </form>
              </section>

              <section className="rounded-2xl border border-border bg-card p-5">
                <div className="flex items-center gap-2 text-primary"><Bot className="size-4" /><h2 className="text-sm font-semibold text-foreground">Collaborators</h2></div>
                <div className="mt-4 space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <span className="flex items-center gap-2 text-xs"><AIAvatar modelId="lumquo-1" className="size-5" />Lumquo</span>
                    <span className="text-[10px] text-muted-foreground">On-demand worker</span>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="flex items-center gap-2 text-xs"><AIAvatar modelId="astra-6-3" className="size-5" />ChatGPT</span>
                    <span className="text-[10px] text-muted-foreground">MCP collaborator</span>
                  </div>
                </div>
                <p className="mt-4 text-[11px] leading-5 text-muted-foreground">
                  Assignments in the starter plans distinguish ChatGPT, Lumquo and owner work. ChatGPT can claim tasks when its MCP client is invoked. Lumquo code generation is a reviewable proposal workflow, but its paid worker is paused. Browser automation, automatic execution, in-engine testing and end-to-end media rendering are not connected yet.
                </p>
              </section>

              <section className="rounded-2xl border border-border bg-card p-5">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="text-sm font-semibold">Capability status</h2>
                  <span className="text-[10px] text-muted-foreground">
                    {getCapabilityCounts().available} ready · {getCapabilityCounts().limited} limited · {getCapabilityCounts().not_connected} not connected
                  </span>
                </div>
                <div className="mt-4 space-y-3">
                  {LUMQUO_CAPABILITIES.map((capability) => (
                    <div key={capability.id} className="border-t border-border/70 pt-3 first:border-0 first:pt-0">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-medium">{capability.name}</span>
                        <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] capitalize text-muted-foreground">
                          {capability.status.replaceAll("_", " ")}
                        </span>
                      </div>
                      <p className="mt-1 text-[10px] leading-4 text-muted-foreground">{capability.summary}</p>
                      <p className="mt-1 text-[10px] leading-4 text-muted-foreground/80">{capability.boundary}</p>
                    </div>
                  ))}
                </div>
              </section>
            </aside>

            <section className="min-w-0 space-y-5">
              <div className="rounded-2xl border border-border bg-card p-5 sm:p-6">
                {selectedProject ? (
                  <>
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-primary">Selected project</p>
                        <h2 className="mt-1 truncate text-xl font-semibold">{selectedProject.title}</h2>
                        {selectedProject.description && <p className="mt-1 text-sm text-muted-foreground">{selectedProject.description}</p>}
                      </div>
                      <span className="rounded-full bg-muted px-2.5 py-1 text-[10px] text-muted-foreground">{projectTasks.length} tasks</span>
                    </div>
                    <section className="mt-6 rounded-xl border border-border p-4">
                      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-sm font-semibold">Project memory</h3>
                            <span className={selectedProject?.status === "archived"
                              ? "rounded-full bg-muted px-2 py-0.5 text-[10px] text-muted-foreground"
                              : "rounded-full bg-primary/10 px-2 py-0.5 text-[10px] text-primary"}>
                              {selectedProject?.status === "archived" ? "Archived · read-only" : "Active"}
                            </span>
                          </div>
                          <p className="mt-1 text-[11px] leading-5 text-muted-foreground">
                            Shared context that stays with this project across task and model handoffs.
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          {memorySaved && <span role="status" className="text-[11px] font-medium text-primary">Saved</span>}
                          <button type="button" onClick={() => void openProjectChat()} disabled={busy || loading}
                            className="rounded-lg border border-border bg-background px-3 py-1.5 text-[10px] font-semibold hover:bg-accent disabled:opacity-50">
                            Open project chat
                          </button>
                          <button type="button" onClick={() => void updateProjectStatus(selectedProject?.status === "archived" ? "active" : "archived")}
                            disabled={busy || loading}
                            className="rounded-lg border border-border bg-background px-3 py-1.5 text-[10px] font-semibold hover:bg-accent disabled:opacity-50">
                            {selectedProject?.status === "archived" ? "Restore project" : "Archive project"}
                          </button>
                        </div>
                      </div>
                      <div className="grid gap-3 md:grid-cols-2">
                        <label className="md:col-span-2">
                          <span className="mb-1.5 block text-xs font-medium">Project name</span>
                          <input value={memoryTitle} onChange={(event) => { setMemoryTitle(event.target.value); setMemorySaved(false); }}
                            maxLength={160} disabled={selectedProject?.status === "archived"}
                            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs outline-none focus:border-primary disabled:opacity-60" />
                        </label>
                        <label>
                          <span className="mb-1.5 block text-xs font-medium">Project template</span>
                          <select value={blueprintId} onChange={(event) => { setBlueprintId(event.target.value as ProjectBlueprintId); setMemorySaved(false); }}
                            disabled={selectedProject?.status === "archived" || projectTasks.length > 0}
                            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs">
                            {PROJECT_BLUEPRINTS.map((blueprint) => <option key={blueprint.id} value={blueprint.id}>{blueprint.label}</option>)}
                          </select>
                        </label>
                        <label>
                          <span className="mb-1.5 block text-xs font-medium">Short visual style</span>
                          <select value={shortVisualStyle} disabled={selectedProject?.status === "archived"}
                            onChange={(event) => { setShortVisualStyle(event.target.value as typeof shortVisualStyle); setMemorySaved(false); }}
                            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs disabled:opacity-60">
                            <option value="illustrated">Illustrated</option><option value="storybook-3d">Storybook 3D</option>
                            <option value="paper">Paper collage</option><option value="clay">Clay</option><option value="motion">Motion graphic</option>
                          </select>
                        </label>
                        <label className="md:col-span-2">
                          <span className="mb-1.5 block text-xs font-medium">Project execution mode</span>
                          <select value={executionMode} disabled={selectedProject?.status === "archived"}
                            onChange={(event) => { setExecutionMode(event.target.value as ProjectExecutionMode); setMemorySaved(false); }}
                            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs disabled:opacity-60">
                            {PROJECT_EXECUTION_MODES.map((mode) => <option key={mode.id} value={mode.id}>{mode.label}</option>)}
                          </select>
                          <span className="mt-1 block text-[10px] leading-4 text-muted-foreground">
                            {PROJECT_EXECUTION_MODES.find((mode) => mode.id === executionMode)?.description}
                          </span>
                        </label>
                        <label className="md:col-span-2">
                          <span className="mb-1.5 block text-xs font-medium">Project brief</span>
                          <textarea value={memoryBrief} disabled={selectedProject?.status === "archived"}
                            onChange={(event) => { setMemoryBrief(event.target.value); setMemorySaved(false); }}
                            maxLength={8000} rows={3} placeholder="What are we creating, and what should the finished result achieve?"
                            className="w-full resize-y rounded-lg border border-border bg-background px-3 py-2 text-xs leading-5 outline-none focus:border-primary disabled:opacity-60" />
                        </label>
                        <label>
                          <span className="mb-1.5 block text-xs font-medium">Target platform / engine</span>
                          <input value={memoryTargetPlatform} disabled={selectedProject?.status === "archived"}
                            onChange={(event) => { setMemoryTargetPlatform(event.target.value); setMemorySaved(false); }}
                            maxLength={200} placeholder="e.g. Roblox / Luau, YouTube Shorts, web"
                            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs outline-none focus:border-primary disabled:opacity-60" />
                        </label>
                        <label>
                          <span className="mb-1.5 block text-xs font-medium">Visual style guide</span>
                          <textarea value={memoryStyleGuide} disabled={selectedProject?.status === "archived"}
                            onChange={(event) => { setMemoryStyleGuide(event.target.value); setMemorySaved(false); }}
                            maxLength={8000} rows={2} placeholder="Colors, tone, references, character consistency…"
                            className="w-full resize-y rounded-lg border border-border bg-background px-3 py-2 text-xs leading-5 outline-none focus:border-primary disabled:opacity-60" />
                        </label>
                        {blueprintId === "youtube_short" && (
                        <label className="md:col-span-2">
                          <span className="mb-1.5 block text-xs font-medium">YouTube Short narration — one scene per line</span>
                          <textarea value={shortScript} disabled={selectedProject?.status === "archived"}
                            onChange={(event) => { setShortScript(event.target.value); setMemorySaved(false); }}
                            maxLength={12000} rows={5} placeholder={"A mysterious glow appears deep beneath the ocean.\nScientists discover strange fish making their own light.\nBut the reason they glow is even stranger."}
                            className="w-full resize-y rounded-lg border border-border bg-background px-3 py-2 text-xs leading-5 outline-none focus:border-primary disabled:opacity-60" />
                          <span className="mt-1 block text-[10px] text-muted-foreground">
                            Each non-empty line becomes one scene. Save the project memory before generating scene visuals.
                          </span>
                        </label>
                        )}
                        <label>
                          <span className="mb-1.5 block text-xs font-medium">Success criteria</span>
                          <textarea value={memorySuccessCriteria} disabled={selectedProject?.status === "archived"}
                            onChange={(event) => { setMemorySuccessCriteria(event.target.value); setMemorySaved(false); }}
                            maxLength={4000} rows={2} placeholder="How will we know the project is finished?"
                            className="w-full resize-y rounded-lg border border-border bg-background px-3 py-2 text-xs leading-5 outline-none focus:border-primary disabled:opacity-60" />
                        </label>
                        <label>
                          <span className="mb-1.5 block text-xs font-medium">Constraints and decisions</span>
                          <textarea value={memoryConstraints} disabled={selectedProject?.status === "archived"}
                            onChange={(event) => { setMemoryConstraints(event.target.value); setMemorySaved(false); }}
                            maxLength={4000} rows={2} placeholder="Budget, scope, technical limits, decisions not to change…"
                            className="w-full resize-y rounded-lg border border-border bg-background px-3 py-2 text-xs leading-5 outline-none focus:border-primary disabled:opacity-60" />
                        </label>
                      </div>
                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                        <p className="text-[10px] text-muted-foreground">Saved to the project record; no provider call is made.</p>
                        <button type="button" onClick={() => void saveProjectMemory()} disabled={busy || loading || selectedProject?.status === "archived" || !memoryTitle.trim()}
                          className="rounded-lg border border-border bg-background px-3 py-2 text-xs font-semibold hover:bg-accent disabled:opacity-50">
                          Save project memory
                        </button>
                      </div>
                    </section>
                    <section className="mt-6 rounded-xl border border-border p-4">
                      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <h3 className="text-sm font-semibold">Requirements & decisions</h3>
                          <p className="mt-1 text-[11px] leading-5 text-muted-foreground">
                            Keep acceptance criteria and technical decisions structured, visible and available to every project chat and task plan.
                          </p>
                          {!requirementsReady && (
                            <p role="status" className="mt-2 text-[10px] leading-4 text-muted-foreground">
                              The requirements/decisions database migration is not applied on this deployment yet. Existing workspace features remain available.
                            </p>
                          )}
                        </div>
                        <div className="flex items-center gap-2 text-[10px] text-muted-foreground">
                          <span>{projectRequirements.length} requirements</span>
                          <span>·</span>
                          <span>{projectDecisions.length} decisions</span>
                        </div>
                      </div>

                      <div className="grid gap-5 xl:grid-cols-2">
                        <div className="min-w-0">
                          <h4 className="text-xs font-semibold">Project requirements</h4>
                          <p className="mt-1 text-[10px] leading-4 text-muted-foreground">
                            Use priority and status to make must-have features and acceptance conditions explicit.
                          </p>
                          <form onSubmit={submitRequirement} className="mt-3 space-y-2 rounded-xl border border-border bg-background/50 p-3">
                            <label className="block">
                              <span className="mb-1 block text-[10px] font-medium">Requirement title</span>
                              <input value={requirementTitle} onChange={(event) => setRequirementTitle(event.target.value)}
                                disabled={!requirementsReady || selectedProject?.status !== "active"} maxLength={200} required
                                placeholder="e.g. Server validates player movement"
                                className="w-full rounded-lg border border-border bg-background px-2.5 py-2 text-xs disabled:opacity-60" />
                            </label>
                            <label className="block">
                              <span className="mb-1 block text-[10px] font-medium">Description</span>
                              <textarea value={requirementDescription} onChange={(event) => setRequirementDescription(event.target.value)}
                                disabled={!requirementsReady || selectedProject?.status !== "active"} maxLength={6000} rows={2}
                                placeholder="Describe the behaviour or constraint that must be met."
                                className="w-full resize-y rounded-lg border border-border bg-background px-2.5 py-2 text-xs disabled:opacity-60" />
                            </label>
                            <div className="grid gap-2 sm:grid-cols-2">
                              <label className="min-w-0">
                                <span className="mb-1 block text-[10px] font-medium">Category</span>
                                <select value={requirementCategory} disabled={!requirementsReady || selectedProject?.status !== "active"}
                                  onChange={(event) => setRequirementCategory(event.target.value as ProjectRequirement["category"])}
                                  className="w-full rounded-lg border border-border bg-background px-2.5 py-2 text-xs disabled:opacity-60">
                                  <option value="functional">Functional</option><option value="non_functional">Non-functional</option>
                                  <option value="technical">Technical</option><option value="design">Design</option>
                                  <option value="security">Security</option><option value="accessibility">Accessibility</option>
                                  <option value="performance">Performance</option><option value="content">Content</option>
                                  <option value="constraint">Constraint</option>
                                </select>
                              </label>
                              <label className="min-w-0">
                                <span className="mb-1 block text-[10px] font-medium">Priority</span>
                                <select value={requirementPriority} disabled={!requirementsReady || selectedProject?.status !== "active"}
                                  onChange={(event) => setRequirementPriority(event.target.value as ProjectRequirement["priority"])}
                                  className="w-full rounded-lg border border-border bg-background px-2.5 py-2 text-xs disabled:opacity-60">
                                  <option value="must">Must have</option><option value="should">Should have</option>
                                  <option value="could">Could have</option><option value="wont">Out of scope</option>
                                </select>
                              </label>
                            </div>
                            <label className="block">
                              <span className="mb-1 block text-[10px] font-medium">Acceptance criteria · one per line</span>
                              <textarea value={requirementCriteria} onChange={(event) => setRequirementCriteria(event.target.value)}
                                disabled={!requirementsReady || selectedProject?.status !== "active"} rows={3} maxLength={6000}
                                placeholder={"Server checks all movement requests.\nInvalid speed changes are rejected.\nA multiplayer test confirms the result."}
                                className="w-full resize-y rounded-lg border border-border bg-background px-2.5 py-2 text-xs disabled:opacity-60" />
                            </label>
                            <button type="submit" disabled={busy || selectedProject?.status !== "active" || !requirementTitle.trim()}
                              className="rounded-lg bg-primary px-3 py-2 text-[10px] font-semibold text-primary-foreground disabled:opacity-50">
                              Add requirement
                            </button>
                          </form>

                          <div className="mt-3 space-y-2">
                            {projectRequirements.length ? projectRequirements.map((requirement) => (
                              <article key={requirement.id} className="rounded-xl border border-border bg-background/50 p-3">
                                <div className="flex flex-wrap items-start justify-between gap-2">
                                  <div className="min-w-0">
                                    <p className="text-xs font-semibold">{requirement.title}</p>
                                    <p className="mt-1 text-[10px] capitalize text-muted-foreground">
                                      {requirement.category.replaceAll("_", " ")} · {requirement.priority.toUpperCase()}
                                    </p>
                                  </div>
                                  <span className="rounded-full bg-muted px-2 py-1 text-[9px] capitalize text-muted-foreground">
                                    {requirement.status.replaceAll("_", " ")}
                                  </span>
                                </div>
                                {requirement.description && <p className="mt-2 whitespace-pre-wrap text-[11px] leading-5 text-muted-foreground">{requirement.description}</p>}
                                {requirement.acceptance_criteria.length > 0 && (
                                  <div className="mt-2">
                                    <p className="text-[9px] font-semibold uppercase tracking-wide text-muted-foreground">Acceptance criteria</p>
                                    <ul className="mt-1 list-disc space-y-1 pl-4 text-[10px] leading-4 text-muted-foreground">
                                      {requirement.acceptance_criteria.map((criterion, index) => <li key={index}>{criterion}</li>)}
                                    </ul>
                                  </div>
                                )}
                                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                                  <label>
                                    <span className="mb-1 block text-[9px] font-medium text-muted-foreground">Priority</span>
                                    <select value={requirement.priority} disabled={busy || !requirementsReady || selectedProject?.status !== "active"}
                                      onChange={(event) => void updateRequirement(requirement.id, { priority: event.target.value as ProjectRequirement["priority"] })}
                                      className="w-full rounded-lg border border-border bg-background px-2 py-1.5 text-[10px] disabled:opacity-60">
                                      <option value="must">Must have</option><option value="should">Should have</option>
                                      <option value="could">Could have</option><option value="wont">Out of scope</option>
                                    </select>
                                  </label>
                                  <label>
                                    <span className="mb-1 block text-[9px] font-medium text-muted-foreground">Status</span>
                                    <select value={requirement.status} disabled={busy || !requirementsReady || selectedProject?.status !== "active"}
                                      onChange={(event) => void updateRequirement(requirement.id, { status: event.target.value as ProjectRequirement["status"] })}
                                      className="w-full rounded-lg border border-border bg-background px-2 py-1.5 text-[10px] capitalize disabled:opacity-60">
                                      <option value="proposed">Proposed</option><option value="accepted">Accepted</option>
                                      <option value="in_progress">In progress</option><option value="satisfied">Satisfied</option>
                                      <option value="rejected">Rejected</option><option value="deferred">Deferred</option>
                                    </select>
                                  </label>
                                </div>
                              </article>
                            )) : (
                              <p className="rounded-lg border border-dashed border-border px-3 py-4 text-center text-[10px] text-muted-foreground">
                                No structured requirements yet.
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="min-w-0">
                          <h4 className="text-xs font-semibold">Decision log</h4>
                          <p className="mt-1 text-[10px] leading-4 text-muted-foreground">
                            Decisions are immutable. To change one, record a new decision and link it to the earlier entry.
                          </p>
                          <form onSubmit={submitDecision} className="mt-3 space-y-2 rounded-xl border border-border bg-background/50 p-3">
                            <label className="block">
                              <span className="mb-1 block text-[10px] font-medium">Decision title</span>
                              <input value={decisionTitle} onChange={(event) => setDecisionTitle(event.target.value)}
                                disabled={!requirementsReady || selectedProject?.status !== "active"} maxLength={200} required
                                placeholder="e.g. Use server-authoritative movement"
                                className="w-full rounded-lg border border-border bg-background px-2.5 py-2 text-xs disabled:opacity-60" />
                            </label>
                            <label className="block">
                              <span className="mb-1 block text-[10px] font-medium">Decision</span>
                              <textarea value={decisionText} onChange={(event) => setDecisionText(event.target.value)}
                                disabled={!requirementsReady || selectedProject?.status !== "active"} maxLength={6000} rows={2} required
                                placeholder="What are we committing to?"
                                className="w-full resize-y rounded-lg border border-border bg-background px-2.5 py-2 text-xs disabled:opacity-60" />
                            </label>
                            <label className="block">
                              <span className="mb-1 block text-[10px] font-medium">Rationale</span>
                              <textarea value={decisionRationale} onChange={(event) => setDecisionRationale(event.target.value)}
                                disabled={!requirementsReady || selectedProject?.status !== "active"} maxLength={6000} rows={2}
                                placeholder="Why is this the right option?"
                                className="w-full resize-y rounded-lg border border-border bg-background px-2.5 py-2 text-xs disabled:opacity-60" />
                            </label>
                            <label className="block">
                              <span className="mb-1 block text-[10px] font-medium">Alternatives considered · one per line</span>
                              <textarea value={decisionAlternatives} onChange={(event) => setDecisionAlternatives(event.target.value)}
                                disabled={!requirementsReady || selectedProject?.status !== "active"} maxLength={6000} rows={2}
                                placeholder={"Trust client movement\nValidate movement on the server"}
                                className="w-full resize-y rounded-lg border border-border bg-background px-2.5 py-2 text-xs disabled:opacity-60" />
                            </label>
                            <label className="block">
                              <span className="mb-1 block text-[10px] font-medium">Supersedes an earlier decision (optional)</span>
                              <select value={supersedesDecisionId} disabled={!requirementsReady || selectedProject?.status !== "active"}
                                onChange={(event) => setSupersedesDecisionId(event.target.value)}
                                className="w-full rounded-lg border border-border bg-background px-2.5 py-2 text-xs disabled:opacity-60">
                                <option value="">New decision</option>
                                {projectDecisions.map((decision) => <option key={decision.id} value={decision.id}>{decision.title} · {new Date(decision.created_at).toLocaleDateString()}</option>)}
                              </select>
                            </label>
                            <button type="submit" disabled={busy || selectedProject?.status !== "active" || !decisionTitle.trim() || !decisionText.trim()}
                              className="rounded-lg bg-primary px-3 py-2 text-[10px] font-semibold text-primary-foreground disabled:opacity-50">
                              Record decision
                            </button>
                          </form>

                          <div className="mt-3 space-y-2">
                            {projectDecisions.length ? projectDecisions.map((decision) => {
                              const superseded = projectDecisions.find((item) => item.id === decision.supersedes_id);
                              return (
                                <article key={decision.id} className="rounded-xl border border-border bg-background/50 p-3">
                                  <div className="flex flex-wrap items-start justify-between gap-2">
                                    <p className="text-xs font-semibold">{decision.title}</p>
                                    <time className="text-[9px] text-muted-foreground" dateTime={decision.created_at}>
                                      {new Date(decision.created_at).toLocaleString()}
                                    </time>
                                  </div>
                                  <p className="mt-2 whitespace-pre-wrap text-[11px] leading-5">{decision.decision}</p>
                                  {decision.rationale && <p className="mt-1 whitespace-pre-wrap text-[10px] leading-4 text-muted-foreground">Rationale: {decision.rationale}</p>}
                                  {decision.alternatives.length > 0 && <p className="mt-1 whitespace-pre-wrap text-[10px] leading-4 text-muted-foreground">Alternatives: {decision.alternatives.join(" · ")}</p>}
                                  {decision.supersedes_id && (
                                    <p className="mt-2 rounded-md bg-muted px-2 py-1 text-[9px] text-muted-foreground">
                                      Supersedes: {superseded?.title ?? "Earlier decision"}
                                    </p>
                                  )}
                                  <p className="mt-2 text-[9px] text-muted-foreground">Immutable record · {decision.created_by}</p>
                                </article>
                              );
                            }) : (
                              <p className="rounded-lg border border-dashed border-border px-3 py-4 text-center text-[10px] text-muted-foreground">
                                No project decisions recorded yet.
                              </p>
                            )}
                          </div>
                        </div>
                      </div>
                    </section>
                    {blueprintId === "youtube_short" && (
                      <section className="mt-6 rounded-xl border border-primary/20 bg-primary/5 p-4">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <h3 className="text-sm font-semibold">YouTube Short Factory</h3>
                            <p className="mt-1 max-w-2xl text-[11px] leading-5 text-muted-foreground">
                              Turn each narration line into a consistent vertical scene visual saved directly to this project.
                            </p>
                          </div>
                          <span className="rounded-full bg-background/80 px-2 py-1 text-[10px] text-muted-foreground">
                            {splitShortScenes(shortScript).length} scenes
                          </span>
                        </div>
                        {shortScript.trim() && memorySaved && (
                          <div className="mt-4 flex flex-wrap gap-2">
                            <button type="button" onClick={() => void deliverFile(
                              new Blob([shortScript.trim() + "\n"], { type: "text/plain;charset=utf-8" }),
                              exportFileBaseName(selectedProject.title) + "-script.txt",
                            )} className="rounded-lg border border-border bg-background px-3 py-2 text-[10px] font-semibold hover:bg-accent">
                              Download script
                            </button>
                            <button type="button" onClick={() => void deliverFile(
                              new Blob([createShortSrt(shortScript)], { type: "application/x-subrip;charset=utf-8" }),
                              exportFileBaseName(selectedProject.title) + "-captions.srt",
                            )} className="rounded-lg border border-border bg-background px-3 py-2 text-[10px] font-semibold hover:bg-accent">
                              Download captions (.srt)
                            </button>
                            <button type="button" onClick={() => void deliverFile(
                              new Blob([JSON.stringify(createShortManifest({
                                projectTitle: selectedProject.title,
                                script: shortScript,
                                visualStyle: shortVisualStyle,
                                targetPlatform: memoryTargetPlatform,
                              }), null, 2)], { type: "application/json;charset=utf-8" }),
                              exportFileBaseName(selectedProject.title) + "-project.json",
                            )} className="rounded-lg border border-border bg-background px-3 py-2 text-[10px] font-semibold hover:bg-accent">
                              Download project manifest
                            </button>
                            <button type="button" onClick={() => void exportShortFactoryPackage()}
                              disabled={exportingShortPackage || selectedProject?.status !== "active" || !memorySaved}
                              className="rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-[10px] font-semibold text-primary hover:bg-primary/10 disabled:opacity-50">
                              {exportingShortPackage ? "Preparing package…" : "Export complete Short package (.zip)"}
                            </button>
                          </div>
                        )}
                        {splitShortScenes(shortScript).length > 0 ? (
                          <div className="mt-4 space-y-3">
                            {splitShortScenes(shortScript).map((scene, index) => {
                              const sceneNumber = index + 1;
                              const sceneArtifact = projectArtifacts.find((artifact) =>
                                artifact.name === "Scene " + String(sceneNumber).padStart(2, "0") + " visual",
                              );
                              const isGenerating = generatingScene === sceneNumber;
                              return (
                                <article key={sceneNumber} className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-background/70 p-3">
                                  {sceneArtifact?.signed_url ? (
                                    <a href={sceneArtifact.signed_url} target="_blank" rel="noreferrer" className="block shrink-0">
                                      <img src={sceneArtifact.signed_url} alt={"Scene " + sceneNumber + " visual"} loading="lazy"
                                        className="h-20 w-14 rounded-md border border-border object-cover" />
                                    </a>
                                  ) : (
                                    <div className="grid h-20 w-14 shrink-0 place-items-center rounded-md border border-dashed border-border bg-muted text-[10px] text-muted-foreground">
                                      Scene {sceneNumber}
                                    </div>
                                  )}
                                  <div className="min-w-0 flex-1">
                                    <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                                      Scene {sceneNumber}{sceneArtifact ? " · v" + sceneArtifact.version : " · no visual yet"}
                                    </p>
                                    <p className="mt-1 text-xs leading-5">{scene}</p>
                                    {sceneArtifact?.metadata?.["status"] === "generating" && (
                                      <p className="mt-1 text-[10px] text-muted-foreground">Image record pending provider completion.</p>
                                    )}
                                  </div>
                                  <button type="button" disabled={generatingScene !== null || busy || selectedProject?.status !== "active" || !memorySaved}
                                    onClick={() => void generateShortSceneImage(scene, sceneNumber)}
                                    className="shrink-0 rounded-lg bg-primary px-3 py-2 text-[10px] font-semibold text-primary-foreground disabled:cursor-not-allowed disabled:opacity-50">
                                    {isGenerating ? "Generating…" : sceneArtifact ? "Regenerate visual" : "Generate visual"}
                                  </button>
                                </article>
                              );
                            })}
                          </div>
                        ) : (
                          <p className="mt-3 text-xs text-muted-foreground">Add narration above, one scene per line, then save project memory to prepare the visuals.</p>
                        )}
                        <p className="mt-3 text-[10px] leading-4 text-muted-foreground">
                          Each image uses one normal photo allowance. Visuals are saved as private project artifacts with versions; no images are generated until you press a scene button. This creates storyboard images, not rendered video footage.
                        </p>
                        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
                          <div>
                            <p className="text-xs font-semibold">Edit the scene images</p>
                            <p className="mt-1 max-w-xl text-[10px] leading-4 text-muted-foreground">
                              Open the browser editor with these private project images imported as editable photo clips. Add narration, captions and music, then export locally.
                            </p>
                          </div>
                          <button type="button" disabled={!projectArtifacts.some((artifact) => artifact.kind === "image" && artifact.signed_url)}
                            onClick={() => void navigate({ to: "/editor", search: { projectId: selectedProject.id } })}
                            className="shrink-0 rounded-lg border border-border bg-background px-3 py-2 text-[10px] font-semibold hover:bg-accent disabled:opacity-50">
                            Open in video editor
                          </button>
                        </div>
                        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
                          <div>
                            <p className="text-xs font-semibold">Create a drawn storyboard video</p>
                            <p className="mt-1 max-w-xl text-[10px] leading-4 text-muted-foreground">
                              Uses Lumquo Video Studio to turn the narration into its existing browser-drawn animation. It uses one normal daily video allowance, no paid AI video provider, and is not realistic AI footage.
                            </p>
                          </div>
                          <button type="button" disabled={busy || generatingScene !== null || selectedProject?.status !== "active" || !memorySaved || !shortScript.trim()}
                            onClick={() => void createShortStoryboardDraft()}
                            className="shrink-0 rounded-lg border border-primary/30 bg-background px-3 py-2 text-[10px] font-semibold text-primary hover:bg-primary/5 disabled:opacity-50">
                            {busy ? "Creating…" : "Create storyboard draft"}
                          </button>
                        </div>
                      </section>
                    )}
                    <div className="mt-6 rounded-xl border border-primary/20 bg-primary/5 p-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <p className="text-xs font-semibold">Start with a project blueprint</p>
                          <p className="mt-1 max-w-xl text-[11px] leading-5 text-muted-foreground">
                            Create an ordered task plan with dependencies. This only saves tasks; it does not start AI workers or consume generation credits.
                          </p>
                        </div>
                        <span className="rounded-full bg-background/80 px-2 py-1 text-[10px] text-muted-foreground">
                          {getProjectBlueprint(blueprintId).steps.length} tasks
                        </span>
                      </div>
                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        <select
                          aria-label="Project blueprint"
                          value={blueprintId}
                          onChange={(event) => setBlueprintId(event.target.value as ProjectBlueprintId)}
                          disabled={busy || projectTasks.length > 0}
                          className="min-w-0 flex-1 rounded-lg border border-border bg-background px-3 py-2 text-xs"
                        >
                          {PROJECT_BLUEPRINTS.map((blueprint) => (
                            <option key={blueprint.id} value={blueprint.id}>{blueprint.label}</option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => void createBlueprintPlan()}
                          disabled={busy || loading || selectedProject?.status !== "active" || projectTasks.length > 0}
                          className="inline-flex items-center gap-2 rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <Workflow className="size-3.5" />
                          {busy ? "Creating plan…" : "Create starter plan"}
                        </button>
                      </div>
                      <p className="mt-2 text-[10px] leading-4 text-muted-foreground">
                        {getProjectBlueprint(blueprintId).summary}
                      </p>
                      {projectTasks.length > 0 && (
                        <p className="mt-2 text-[10px] text-muted-foreground">
                          This project already has tasks. Starter plans are only added to empty projects to avoid duplicating or overwriting work.
                        </p>
                      )}
                      <p className="mt-2 text-[10px] leading-4 text-muted-foreground">
                        Specialist labels (researcher, writer, designer, coder, QA and others) organize the work; they are not separate running agents yet. ChatGPT can claim its assigned tasks and return reviewable text or code-file proposals through MCP when actively invoked. Lumquo's paid worker remains paused, and human-owned steps still need a connected tool or your action.
                      </p>
                    </div>
                    <form onSubmit={submitTask} className="mt-6 grid gap-3 border-t border-border pt-5 md:grid-cols-2">
                      <div className="md:col-span-2">
                        <label htmlFor="task-title" className="mb-1.5 block text-xs font-medium">Task title</label>
                        <input id="task-title" value={taskTitle} onChange={(event) => setTaskTitle(event.target.value)}
                          placeholder="e.g. Design the survival inventory system" maxLength={200} required
                          className="w-full rounded-lg border border-border bg-background px-3 py-2.5 text-sm outline-none focus:border-primary" />
                      </div>
                      <div className="md:col-span-2">
                        <label htmlFor="task-description" className="mb-1.5 block text-xs font-medium">Instructions and acceptance criteria</label>
                        <textarea id="task-description" value={taskDescription} onChange={(event) => setTaskDescription(event.target.value)}
                          placeholder="Describe what the collaborator should deliver…" rows={3} maxLength={12000}
                          className="w-full resize-y rounded-lg border border-border bg-background px-3 py-2.5 text-sm outline-none focus:border-primary" />
                      </div>
                      <div>
                        <label className="mb-1.5 block text-xs font-medium" htmlFor="task-assignee">Assign to</label>
                        <Select value={assignee} onValueChange={(value) => {
                          setAssignee(value);
                          if (value !== "chatgpt") setOutputMode("text");
                        }}>
                          <SelectTrigger id="task-assignee" className="w-full bg-background">
                            <SelectValue>
                              <span className="flex items-center gap-2 text-xs">
                                {assignee === "lumquo" ? <AIAvatar modelId="lumquo-1" className="size-5" /> : assignee === "chatgpt" ? <AIAvatar modelId="astra-6-3" className="size-5" /> : <span className="grid size-5 place-items-center rounded-full bg-muted text-[10px]">Me</span>}
                                {assignee === "lumquo" ? "Lumquo (queued)" : assignee === "chatgpt" ? "ChatGPT" : "Me"}
                              </span>
                            </SelectValue>
                          </SelectTrigger>
                          <SelectContent align="start">
                            <SelectItem value="lumquo"><span className="flex items-center gap-2"><AIAvatar modelId="lumquo-1" className="size-6" />Lumquo (queued)</span></SelectItem>
                            <SelectItem value="chatgpt"><span className="flex items-center gap-2"><AIAvatar modelId="astra-6-3" className="size-6" />ChatGPT</span></SelectItem>
                            <SelectItem value="human"><span className="flex items-center gap-2"><span className="grid size-6 place-items-center rounded-full bg-muted text-[10px]">Me</span>Me</span></SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div>
                        <label htmlFor="task-output-mode" className="mb-1.5 block text-xs font-medium">Deliverable</label>
                        <select id="task-output-mode" value={outputMode} disabled={assignee !== "chatgpt"} onChange={(event) => setOutputMode(event.target.value as "text" | "code")}
                          className="w-full rounded-lg border border-border bg-background px-3 py-2.5 text-sm">
                          <option value="text">Text response</option>
                          <option value="code">Generate project files</option>
                        </select>
                        <p className="mt-1.5 text-[10px] leading-4 text-muted-foreground">
                          Code proposals are sent to ChatGPT for review. Files enter the project only after you accept them. Lumquo's paid worker remains paused.
                        </p>
                      </div>
                      <div>
                        <label className="mb-1.5 block text-xs font-medium" htmlFor="task-specialist-role">Specialist role</label>
                        <select id="task-specialist-role" value={specialistRole}
                          onChange={(event) => setSpecialistRole(event.target.value as BlueprintSpecialistRole)}
                          className="w-full rounded-lg border border-border bg-background px-3 py-2.5 text-sm">
                          <option value="planner">Planner</option>
                          <option value="writer">Writer</option>
                          <option value="researcher">Researcher</option>
                          <option value="designer">Designer</option>
                          <option value="illustrator">Illustrator</option>
                          <option value="architect">Architect</option>
                          <option value="coder">Coder</option>
                          <option value="audio_producer">Audio producer</option>
                          <option value="video_editor">Video editor</option>
                          <option value="integrator">Integrator</option>
                          <option value="qa">Quality assurance</option>
                          <option value="publisher">Publisher</option>
                          <option value="builder">General builder</option>
                        </select>
                      </div>
                      <div>
                        <label htmlFor="task-priority" className="mb-1.5 block text-xs font-medium">Priority</label>
                        <select id="task-priority" value={priority} onChange={(event) => setPriority(event.target.value)}
                          className="w-full rounded-lg border border-border bg-background px-3 py-2.5 text-sm">
                          <option value="5">Urgent</option><option value="4">High</option><option value="3">Normal</option>
                          <option value="2">Low</option><option value="1">Very low</option><option value="0">Backlog</option>
                        </select>
                      </div>
                      <div className="md:col-span-2">
                        <button type="submit" disabled={busy || selectedProject?.status !== "active" || !taskTitle.trim()}
                          className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-xs font-semibold text-primary-foreground disabled:opacity-50">
                          <Plus className="size-3.5" /> Add task
                        </button>
                      </div>
                    </form>
                  </>
                ) : (
                  <div className="py-10 text-center">
                    <Sparkles className="mx-auto size-8 text-primary" />
                    <h2 className="mt-3 text-lg font-semibold">Start your first project</h2>
                    <p className="mt-1 text-sm text-muted-foreground">Create a project on the left, then divide the work between Lumquo and ChatGPT.</p>
                  </div>
                )}
              </div>

              {selectedProject && (
                <>
                <section className="rounded-2xl border border-border bg-card p-5 sm:p-6">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="text-sm font-semibold">Project artifacts</h2>
                      <p className="mt-1 text-[10px] text-muted-foreground">Versioned references to approved project deliverables. File bytes remain with their original provider.</p>
                    </div>
                    <span className="text-[10px] text-muted-foreground">{projectArtifacts.length} references</span>
                  </div>
                  <form onSubmit={submitArtifact} className="grid gap-2 rounded-xl border border-border bg-background/50 p-3 sm:grid-cols-[1fr_1.5fr_auto]">
                    <label className="min-w-0">
                      <span className="mb-1 block text-[10px] font-medium">Artifact name</span>
                      <input value={artifactName} disabled={selectedProject.status === "archived"}
                        onChange={(event) => { setArtifactName(event.target.value); setArtifactSaved(false); }}
                        placeholder="e.g. Final thumbnail" maxLength={240} required
                        className="w-full rounded-lg border border-border bg-background px-2.5 py-2 text-xs outline-none focus:border-primary" />
                    </label>
                    <label className="min-w-0">
                      <span className="mb-1 block text-[10px] font-medium">HTTPS link</span>
                      <input type="url" value={artifactUrl} disabled={selectedProject.status === "archived"}
                        onChange={(event) => { setArtifactUrl(event.target.value); setArtifactSaved(false); }}
                        placeholder="https://…" maxLength={2000} required
                        className="w-full rounded-lg border border-border bg-background px-2.5 py-2 text-xs outline-none focus:border-primary" />
                    </label>
                    <div className="flex items-end gap-2">
                      <label className="min-w-0 flex-1">
                        <span className="mb-1 block text-[10px] font-medium">Type</span>
                        <select value={artifactKind} disabled={selectedProject.status === "archived"}
                          onChange={(event) => setArtifactKind(event.target.value as ProjectArtifact["kind"])}
                          className="w-full rounded-lg border border-border bg-background px-2 py-2 text-xs">
                          <option value="other">Other</option><option value="source">Source</option><option value="document">Document</option>
                          <option value="image">Image</option><option value="video">Video</option><option value="audio">Audio</option><option value="build">Build</option>
                        </select>
                      </label>
                      <button type="submit" disabled={busy || selectedProject.status !== "active" || !artifactName.trim() || !artifactUrl.trim()}
                        className="shrink-0 rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50">Add</button>
                    </div>
                  </form>
                  <p className="mt-2 text-[10px] leading-4 text-muted-foreground">
                    Only add HTTPS links you are allowed to share. Do not paste passwords, private access tokens or signed URLs that grant permanent access.
                  </p>
                  <label className="mt-3 block rounded-lg border border-dashed border-border p-3">
                    <span className="mb-1 block text-[10px] font-medium">Upload a private project file</span>
                    <input type="file" accept={PROJECT_ARTIFACT_UPLOAD_ACCEPT}
                      disabled={busy || selectedProject.status === "archived"}
                      onChange={(event) => void submitArtifactFile(event)}
                      className="block w-full text-[11px] text-muted-foreground file:mr-3 file:rounded-md file:border-0 file:bg-secondary file:px-3 file:py-1.5 file:text-xs file:font-semibold" />
                    <span className="mt-1 block text-[10px] text-muted-foreground">
                      Source files, documents and ZIP builds · 10 MB maximum. Images and videos continue to use their existing allowance-controlled flows.
                    </span>
                  </label>
                  {artifactSaved && <p role="status" className="mt-2 text-[10px] font-medium text-primary">Artifact reference saved.</p>}
                  {projectArtifactGroups.length ? (
                    <div className="mt-3 space-y-2">
                      {projectArtifactGroups.map((group) => (
                        <details key={group.name} className="overflow-hidden rounded-lg border border-border">
                          <summary className="cursor-pointer px-3 py-2 text-xs font-medium">
                            {group.name}
                            <span className="ml-2 text-[10px] text-muted-foreground">
                              v{group.latest.version} current · {group.versions.length} {group.versions.length === 1 ? "version" : "versions"}
                            </span>
                          </summary>
                          <div className="space-y-2 border-t border-border p-2">
                            {group.versions.map((artifact) => (
                              <div key={artifact.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border/70 px-3 py-2">
                                <div className="min-w-0">
                                  <p className="truncate text-xs font-medium">
                                    v{artifact.version}
                                    <span className="ml-2 text-[10px] font-normal text-muted-foreground">
                                      {artifact.version === group.latest.version ? "Current revision" : "Previous revision"}
                                    </span>
                                  </p>
                                  <p className="mt-0.5 text-[10px] capitalize text-muted-foreground">
                                    {artifact.kind} · {artifact.created_by} · {new Date(artifact.created_at).toLocaleString()}
                                  </p>
                                  {artifact.metadata?.["asset_type"] === "roblox_playtest_review" && (
                                    <p className="mt-1 text-[10px] text-muted-foreground">
                                      Studio triage · {typeof artifact.metadata["error_count"] === "number" ? artifact.metadata["error_count"] : 0} errors · {typeof artifact.metadata["warning_count"] === "number" ? artifact.metadata["warning_count"] : 0} warnings · {typeof artifact.metadata["source_reference_count"] === "number" ? artifact.metadata["source_reference_count"] : 0} linked source locations · human review required
                                    </p>
                                  )}
                                </div>
                                   {artifact.metadata?.["asset_type"] === "roblox_repair_review_packet" && (
                                     <p className="mt-1 text-[10px] text-muted-foreground">
                                       Repair review packet · {typeof artifact.metadata["linked_diagnostic_count"] === "number" ? artifact.metadata["linked_diagnostic_count"] : 0} verified references · no code changes proposed · owner approval required
                                     </p>
                                   )}
                                {artifact.signed_url && artifact.kind === "image" ? (
                                  <a href={artifact.signed_url} target="_blank" rel="noreferrer"
                                    aria-label={`Open ${artifact.name} version ${artifact.version}`} className="block">
                                    <img src={artifact.signed_url} alt={`${artifact.name} version ${artifact.version}`} loading="lazy"
                                      className="h-16 w-24 rounded-md border border-border object-cover" />
                                  </a>
                                ) : artifact.signed_url ? (
                                  <a href={artifact.signed_url} target="_blank" rel="noreferrer" className="text-[10px] font-medium text-primary hover:underline">Open private asset</a>
                                ) : artifact.external_url ? (
                                  <a href={artifact.external_url} target="_blank" rel="noreferrer" className="text-[10px] font-medium text-primary hover:underline">Open reference</a>
                                ) : (
                                  <span className="text-[10px] text-muted-foreground">Asset link unavailable</span>
                                )}
                              </div>
                            ))}
                          </div>
                        </details>
                      ))}
                    </div>
                  ) : (
                    <p className="mt-3 text-xs text-muted-foreground">No artifacts registered yet. Add a link to an approved image, script, document, audio clip, video or build.</p>
                  )}
                </section>
                <section className="rounded-2xl border border-border bg-card p-5 sm:p-6">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="text-sm font-semibold">Project files</h2>
                      <span className="text-[10px] text-muted-foreground">
                        {projectFilePaths.length} files · {projectFiles.length} revisions
                      </span>
                    </div>
                    <button type="button" onClick={() => void exportProjectSourceFiles()}
                      disabled={!currentProjectFiles.length || exportingProjectFiles}
                      className="rounded-md border border-border px-3 py-1.5 text-[10px] font-semibold text-primary hover:bg-muted disabled:opacity-50">
                      {exportingProjectFiles ? "Preparing ZIP…" : "Download current files as ZIP"}
                    </button>
                  </div>
                  {projectFilePaths.length ? (
                    <div className="space-y-2">
                      {projectFilePaths.map(({ path, versions }) => {
                        const currentVersion = versions.find((file) => file.is_current);
                        const compareFile = versions.find((file) => file.id === compareFileRevisionId);
                        return (
                          <details key={path} className="overflow-hidden rounded-lg border border-border">
                            <summary className="cursor-pointer px-3 py-2 text-xs font-medium">
                              {path}
                              <span className="ml-2 text-[10px] text-muted-foreground">
                                {currentVersion ? "current v" + currentVersion.version : "current version unavailable"} · {versions.length} loaded
                              </span>
                            </summary>
                            <div className="space-y-2 border-t border-border p-3">
                              {versions.map((file) => (
                                <details key={file.id} className="overflow-hidden rounded-lg border border-border/70">
                                  <summary className="cursor-pointer px-3 py-2 text-[11px] font-medium">
                                    v{file.version}
                                    <span className="ml-2 text-[10px] text-muted-foreground">
                                      {file.is_current ? "Current revision" : "Previous revision"}
                                    </span>
                                  </summary>
                                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-3 py-2">
                                    <span className="text-[10px] text-muted-foreground">Saved {new Date(file.created_at).toLocaleString()}</span>
                                    <div className="flex items-center gap-3">
                                      {!file.is_current && currentVersion && (
                                        <button type="button" disabled={busy || restoringFileId !== null}
                                          onClick={() => setCompareFileRevisionId(
                                            compareFileRevisionId === file.id ? null : file.id,
                                          )}
                                          aria-pressed={compareFileRevisionId === file.id}
                                          className="text-[10px] font-semibold text-muted-foreground hover:text-primary disabled:opacity-50">
                                          {compareFileRevisionId === file.id ? "Hide comparison" : "Compare with current"}
                                        </button>
                                      )}
                                      {!file.is_current && (
                                        <button type="button" disabled={busy || restoringFileId !== null}
                                          onClick={() => void restoreProjectFile(file)}
                                          className="text-[10px] font-semibold text-primary hover:underline disabled:opacity-50">
                                          {restoringFileId === file.id ? "Restoring…" : "Restore as current"}
                                        </button>
                                      )}
                                      <button type="button" onClick={() => downloadProjectFile(file.path, file.content)}
                                        className="text-[10px] font-medium text-primary hover:underline">Download</button>
                                    </div>
                                  </div>
                                  <pre className="max-h-96 overflow-auto border-t border-border bg-background p-3 text-[11px] leading-5"><code>{file.content}</code></pre>
                                </details>
                              ))}
                              {compareFile && currentVersion && (
                                <section className="rounded-lg border border-primary/20 bg-primary/[0.03] p-3">
                                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                                    <div>
                                      <p className="text-xs font-semibold">Revision comparison</p>
                                      <p className="mt-0.5 text-[10px] text-muted-foreground">
                                        Previous v{compareFile.version} compared with current v{currentVersion.version}. Both revisions remain unchanged.
                                      </p>
                                    </div>
                                    <button type="button" onClick={() => setCompareFileRevisionId(null)}
                                      className="text-[10px] font-medium text-primary hover:underline">Close</button>
                                  </div>
                                  <div className="grid gap-3 md:grid-cols-2">
                                    <div className="min-w-0">
                                      <p className="mb-1 text-[10px] font-semibold text-muted-foreground">Previous · v{compareFile.version}</p>
                                      <pre className="max-h-80 overflow-auto rounded-md border border-border bg-background p-2 text-[10px] leading-4"><code>{compareFile.content}</code></pre>
                                    </div>
                                    <div className="min-w-0">
                                      <p className="mb-1 text-[10px] font-semibold text-primary">Current · v{currentVersion.version}</p>
                                      <pre className="max-h-80 overflow-auto rounded-md border border-border bg-background p-2 text-[10px] leading-4"><code>{currentVersion.content}</code></pre>
                                    </div>
                                  </div>
                                </section>
                              )}
                            </div>
                          </details>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground">No accepted source files yet. Generate a code proposal and accept it to create the first project files.</p>
                  )}
                </section>
                </>
              )}

              <div className="rounded-2xl border border-border bg-card p-5 sm:p-6">
                <div className="mb-4">
                  <div className="flex items-center justify-between gap-3">
                    <h2 className="text-sm font-semibold">Task board</h2>
                    <span className="text-[10px] text-muted-foreground">{completedTasks}/{projectTasks.length} completed</span>
                  </div>
                  <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar"
                    aria-label="Project task completion" aria-valuemin={0} aria-valuemax={100} aria-valuenow={projectProgress}>
                    <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${projectProgress}%` }} />
                  </div>
                  <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[10px] text-muted-foreground">
                    <span>{completedTasks} complete</span><span>{activeTasks} active</span><span>{waitingTasks} waiting</span>
                  </div>
                  {projectTasks.length > 0 && (
                    <div className="mt-3 rounded-lg border border-border bg-background/60 px-3 py-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Execution session</span>
                        {currentExecutionSession ? (
                          <span className="rounded-full border border-border px-2 py-0.5 text-[10px] font-medium capitalize">
                            {currentExecutionSession.status.replaceAll("_", " ")}
                          </span>
                        ) : <span className="text-[10px] text-muted-foreground">Not started</span>}
                      </div>
                      {!executionSessionsReady ? (
                        <p className="mt-1 text-[10px] text-muted-foreground">Session controls will appear after the execution-session migration is enabled on this deployment.</p>
                      ) : currentExecutionSession ? (
                        <>
                          <div className="mt-2 flex items-center justify-between gap-3 text-[10px] text-muted-foreground">
                            <span>{sessionExecutionModeLabel}</span>
                            <span className="tabular-nums">{sessionResolvedCount}/{sessionTaskCount} tasks resolved</span>
                          </div>
                          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted"
                            role="progressbar" aria-label="Execution session progress"
                            aria-valuemin={0} aria-valuemax={100} aria-valuenow={sessionProgressPercent}>
                            <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${sessionProgressPercent}%` }} />
                          </div>
                          {executionSessionProgress && (
                            <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-muted-foreground">
                              <span>{executionSessionProgress.queued_for_chatgpt} ChatGPT-ready</span>
                              <span>{executionSessionProgress.active_leases} active</span>
                              <span>{executionSessionProgress.awaiting_owner_review} in review</span>
                              <span>{executionSessionProgress.blocked_task_ids.length} blocked</span>
                              {executionSessionProgress.owner_intervention_required && (
                                <span className="font-semibold text-destructive">
                                  {executionSessionProgress.owner_intervention_task_ids.length + executionSessionProgress.missing_task_ids.length} need owner action
                                </span>
                              )}
                            </div>
                          )}
                          {executionSessionProgressLoading && (
                            <p className="mt-1 text-[10px] text-muted-foreground">Refreshing session progress…</p>
                          )}
                          {executionSessionProgressError && (
                            <p className="mt-1 text-[10px] text-muted-foreground">{executionSessionProgressError}</p>
                          )}
                          {executionSessionProgress && (
                            <p className="mt-1 text-[10px] text-muted-foreground">
                              {executionSessionNextActionLabel(executionSessionProgress.next_action)}
                            </p>
                          )}
                          {currentExecutionSession.checkpoint_summary && (
                            <p className="mt-2 text-[10px] leading-4 text-muted-foreground">
                              Last checkpoint note: {currentExecutionSession.checkpoint_summary}
                            </p>
                          )}
                          {currentExecutionSession.status === "paused_testing" && (
                            <p className="mt-2 text-[11px] text-muted-foreground">Testing checkpoint: run the milestone tests, then confirm the results before continuing.</p>
                          )}
                          {currentExecutionSession.status === "paused_approval" && (
                            <p className="mt-2 text-[11px] text-muted-foreground">Approval checkpoint: review the completed milestone and authorize the next wave.</p>
                          )}
                          {currentExecutionSession.status === "running" && currentWaveTasks.length === 0 && (
                            <p className="mt-2 text-[11px] text-muted-foreground">
                              No task is currently claimable in this wave. Lumquo will re-evaluate the approved plan when an included prerequisite or task changes; blocked work still needs attention.
                            </p>
                          )}
                          {currentWaveTasks.length > 0 && (
                            <div className="mt-2 rounded-md border border-border bg-card/60 p-2">
                              <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Current wave</p>
                              <ul className="mt-1 space-y-1">
                                {currentWaveTasks.map((task) => {
                                  const taskProgress = executionSessionProgress?.tasks.find((item) => item.id === task.id);
                                  return (
                                    <li key={task.id} className="flex flex-wrap items-center gap-2 text-[11px]">
                                      <span className="min-w-0 flex-1">{task.title}</span>
                                      <span className="text-[10px] capitalize text-muted-foreground">{statusLabel(task.status)}</span>
                                      {taskProgress && taskProgress.claim_attempts > 0 && (
                                        <span className="text-[10px] text-muted-foreground tabular-nums">
                                          {taskProgress.claim_attempts}/3 attempts · {taskProgress.attempts_remaining} left
                                        </span>
                                      )}
                                      {taskProgress?.owner_intervention_required && (
                                        <span className="text-[10px] font-semibold text-destructive">Owner action</span>
                                      )}
                                      {taskProgress?.lease_expired && (
                                        <span className="text-[10px] font-semibold text-destructive">Lease expired</span>
                                      )}
                                    </li>
                                  );
                                })}
                              </ul>
                            </div>
                          )}
                          {currentSessionEvents.length > 0 && (
                            <div className="mt-2 flex flex-wrap gap-2">
                              {currentSessionEvents.map((event) => (
                                <span key={event.id} className="text-[9px] text-muted-foreground">
                                  {event.event_type.replaceAll("_", " ")} · {new Date(event.created_at).toLocaleString()}
                                </span>
                              ))}
                            </div>
                          )}
                          <div className="mt-3 flex flex-wrap gap-2">
                            {(currentExecutionSession.status === "paused_testing" || currentExecutionSession.status === "paused_approval") && (
                              <button type="button" onClick={() => void resumeExecutionSession()} disabled={busy || selectedProject?.status === "archived"}
                                className="rounded-lg bg-primary px-3 py-1.5 text-[10px] font-semibold text-primary-foreground disabled:opacity-50">
                                {currentExecutionSession.status === "paused_testing" ? "Confirm tests and continue" : "Approve and continue"}
                              </button>
                            )}
                            {["running", "paused_testing", "paused_approval"].includes(currentExecutionSession.status) && (
                              <button type="button" onClick={() => void cancelExecutionSession()} disabled={busy || selectedProject?.status === "archived"}
                                className="rounded-lg border border-border bg-background px-3 py-1.5 text-[10px] font-semibold hover:bg-accent disabled:opacity-50">
                                Cancel session
                              </button>
                            )}
                            {["completed", "cancelled", "failed"].includes(currentExecutionSession.status) && projectHasUnfinishedTasks && (
                              <button type="button" onClick={() => void startExecutionSession()} disabled={busy || selectedProject?.status === "archived"}
                                className="rounded-lg border border-border bg-background px-3 py-1.5 text-[10px] font-semibold hover:bg-accent disabled:opacity-50">
                                Start a new session
                              </button>
                            )}
                          </div>
                        </>
                      ) : (
                        <>
                          <p className="mt-1 text-[10px] text-muted-foreground">The dependency planner is a preview until you explicitly start a session. No worker or provider is invoked.</p>
                          <button type="button" onClick={() => void startExecutionSession()} disabled={busy || selectedProject?.status === "archived" || !projectHasUnfinishedTasks || !executionSessionsReady}
                            className="mt-2 rounded-lg bg-primary px-3 py-1.5 text-[10px] font-semibold text-primary-foreground disabled:opacity-50">
                            Start execution session
                          </button>
                        </>
                      )}
                    </div>
                  )}
                  {projectTasks.length > 0 && (
                    <div className="mt-3 rounded-lg border border-border bg-background/60 px-3 py-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Execution plan · preview only</span>
                        <span className="text-[10px] text-muted-foreground">{executionPlan.readyWaves.reduce((count, wave) => count + wave.length, 0)} ready · {executionPlan.waiting.length} waiting · {executionPlan.blocked.length} blocked</span>
                      </div>
                      {executionPlan.hasCycle && <p className="mt-1 text-[10px] text-destructive">A dependency cycle was detected. Review the task dependencies before proceeding.</p>}
                      {executionPlan.readyWaves[0]?.length ? (
                        <p className="mt-1 text-[11px] text-muted-foreground">Next eligible: {executionPlan.readyWaves[0].map((task) => task.title).join(" · ")}</p>
                      ) : <p className="mt-1 text-[11px] text-muted-foreground">No queued tasks are currently eligible to start.</p>}
                      <div className="mt-2 border-t border-border pt-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Execution policy · {executionModeLabel}</span>
                          <span className="text-[10px] text-muted-foreground">Preview only</span>
                        </div>
                        <p className="mt-1 text-[10px] text-muted-foreground">Routine work: {routineGate.decision === "continue" ? "continues" : "pauses for approval"}.</p>
                        <p className="text-[10px] text-muted-foreground">Major milestone: {milestoneGate.decision === "continue" ? "continues" : milestoneGate.decision === "pause_for_testing" ? "pauses for your testing" : "waits for your approval"}.</p>
                        <p className="text-[10px] text-muted-foreground">Paid actions: always require separate approval.</p>
                        {paidActionGate.requiresExplicitApproval && <p className="text-[10px] text-muted-foreground">External, destructive, publishing and sensitive actions are also approval-gated.</p>}
                      </div>
                      <p className="mt-1 text-[10px] text-muted-foreground">Planning only. No worker is started and no task is claimed.</p>
                    </div>
                  )}
                </div>
                {loading ? <p className="py-8 text-center text-xs text-muted-foreground">Loading tasks…</p>
                  : !selectedProject ? <p className="py-8 text-center text-xs text-muted-foreground">Select or create a project to see its tasks.</p>
                  : projectTasks.length === 0 ? <p className="py-8 text-center text-xs text-muted-foreground">No tasks yet. Add the first task above.</p>
                  : <div className="space-y-3">
                    {projectTasks.map((task) => {
                      const summary = typeof task.output?.["summary"] === "string" ? task.output["summary"] : "";
                      const role = typeof task.input?.["specialist_role"] === "string"
                        ? task.input["specialist_role"].replaceAll("_", " ")
                        : "";
                      const prerequisites = projectDependencies
                        .filter((dependency) => dependency.task_id === task.id)
                        .map((dependency) => projectTasks.find((item) => item.id === dependency.depends_on_task_id))
                        .filter((item): item is Task => Boolean(item));
                      const unresolved = prerequisites.filter((item) => item.status !== "completed");
                      const readiness = getProjectTaskReadiness(task, projectTasks, projectDependencies);
                      return (
                        <article key={task.id} className="rounded-xl border border-border bg-background/60 p-4">
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="min-w-0">
                              <h3 className="text-sm font-semibold">{task.title}</h3>
                              {task.description && <p className="mt-1 whitespace-pre-wrap text-xs leading-5 text-muted-foreground">{task.description}</p>}
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="shrink-0 rounded-full bg-muted px-2.5 py-1 text-[10px] font-medium capitalize text-muted-foreground">{statusLabel(task.status)}</span>
                              <span className="shrink-0 rounded-full border border-border px-2.5 py-1 text-[10px] font-medium capitalize text-muted-foreground" title={readiness.explanation}>{readiness.label}</span>
                            </div>
                          </div>
                          {readiness.explanation && (
                            <p className="mt-2 text-[11px] leading-5 text-muted-foreground">{readiness.explanation}</p>
                          )}
                          {prerequisites.length > 0 && (
                            <div className="mt-3 rounded-lg border border-border bg-card/70 px-3 py-2">
                              <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                                {unresolved.length > 0 ? "Waiting for prerequisites" : "Prerequisites complete"}
                              </p>
                              <ul className="mt-1 space-y-1 text-[11px]">
                                {prerequisites.map((prerequisite) => (
                                  <li key={prerequisite.id} className="flex items-center gap-2">
                                    <span className={prerequisite.status === "completed" ? "text-primary" : "text-muted-foreground"}>
                                      {prerequisite.status === "completed" ? "✓" : "•"}
                                    </span>
                                    <span>{prerequisite.title}</span>
                                    <span className="ml-auto capitalize text-[10px] text-muted-foreground">{statusLabel(prerequisite.status)}</span>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}
                          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-[10px] text-muted-foreground">
                            <span className="inline-flex items-center gap-1.5">
                              {task.assigned_to === "lumquo" ? <AIAvatar modelId="lumquo-1" className="size-4" /> : task.assigned_to === "chatgpt" ? <AIAvatar modelId="astra-6-3" className="size-4" /> : <Bot className="size-3" />}
                              {task.assigned_to === "human" ? "Me" : task.assigned_to}
                            </span>
                            {typeof task.input?.["specialist_role"] === "string" && (
                              <span className="rounded-full border border-border px-2 py-0.5 text-[10px] capitalize">
                                {task.input["specialist_role"].replaceAll("_", " ")} role
                              </span>
                            )}
                            {role && <span className="capitalize">Role: {role}</span>}
                            <span className="inline-flex items-center gap-1"><Clock3 className="size-3" /> Priority {task.priority}</span>
                            <span>Updated {new Date(task.updated_at).toLocaleString()}</span>
                          </div>
                          {task.assigned_to === "lumquo" && task.status === "queued" && (
                            <div className="mt-3 rounded-lg border border-border bg-muted/40 px-3 py-2">
                              <p className="text-[11px] font-medium text-muted-foreground">Lumquo worker paused</p>
                              <p className="mt-1 text-[10px] leading-4 text-muted-foreground">This task is queued safely. Paid model execution remains disabled until cost estimates and usage reservations are approved.</p>
                            </div>
                          )}
                          {summary && (
                            <div className="mt-3 rounded-lg border border-border bg-card p-3">
                              <p className="text-[10px] font-semibold uppercase tracking-wide text-primary">
                                {task.output?.["mode"] === "code" ? "Code proposal" : "Submitted result"}
                              </p>
                              <p className="mt-1 whitespace-pre-wrap text-xs leading-5">{summary}</p>
                            </div>
                          )}
                          {Array.isArray(task.output?.["files"]) && task.output["files"].length > 0 && (
                            <div className="mt-3 space-y-2">
                              <p className="text-[10px] font-semibold uppercase tracking-wide text-primary">Proposed files · {task.output["files"].length}</p>
                              {task.output["files"].map((file, index) => {
                                if (!file || typeof file !== "object" || typeof file.path !== "string" || typeof file.content !== "string") return null;
                                return (
                                  <details key={file.path + index} className="overflow-hidden rounded-lg border border-border bg-card">
                                    <summary className="cursor-pointer px-3 py-2 text-xs font-medium">{file.path}</summary>
                                    <div className="flex justify-end border-t border-border px-3 py-2">
                                      <button type="button" onClick={() => downloadProjectFile(file.path, file.content)}
                                        className="text-[10px] font-medium text-primary hover:underline">Download proposal</button>
                                    </div>
                                    <pre className="max-h-96 overflow-auto border-t border-border bg-background p-3 text-[11px] leading-5"><code>{file.content}</code></pre>
                                  </details>
                                );
                              })}
                            </div>
                          )}
                          {task.status === "review" && (
                            <div className="mt-3 flex flex-wrap gap-2">
                              <button type="button" disabled={busy} onClick={() => void reviewTask(task.id, "accept")}
                                className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-[11px] font-semibold text-primary-foreground disabled:opacity-50">
                                <CheckCircle2 className="size-3.5" /> {task.output?.["mode"] === "code" ? "Accept files into project" : "Accept result"}
                              </button>
                              <button type="button" disabled={busy} onClick={() => void reviewTask(task.id, "rework")}
                                className="rounded-lg border border-border px-3 py-2 text-[11px] font-medium hover:bg-accent disabled:opacity-50">
                                {task.assigned_to === "chatgpt" ? "Send back to ChatGPT" : task.assigned_to === "lumquo" ? "Send back to Lumquo" : "Reopen task"}
                              </button>
                            </div>
                          )}
                        </article>
                      );
                    })}
                  </div>}
              </div>

              <section className="mt-5 rounded-2xl border border-border bg-card p-5 sm:p-6">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-semibold">Project activity</h2>
                    <p className="mt-1 text-[10px] text-muted-foreground">Project memory changes, task events and review history.</p>
                  </div>
                  <span className="text-[10px] text-muted-foreground">{projectEvents.length} recent events</span>
                </div>
                {projectEvents.length > 0 ? (
                  <ol className="mt-4 space-y-3">
                    {projectEvents.map((event) => {
                      const task = event.scope === "task" && event.task_id
                        ? projectTasks.find((item) => item.id === event.task_id)
                        : null;
                      const decision = typeof event.payload?.["decision"] === "string" ? event.payload["decision"] : "";
                      const changedFields = event.scope === "project" && Array.isArray(event.payload?.["changed_fields"])
                        ? event.payload["changed_fields"].filter((field): field is string => typeof field === "string")
                        : [];
                      const detail = event.scope === "project"
                        ? changedFields.length ? "Changed: " + changedFields.join(", ") : selectedProject?.title ?? "Project settings"
                        : task?.title ?? "Project task";
                      return (
                        <li key={event.id} className="flex gap-3">
                          <span className="mt-1.5 size-2 shrink-0 rounded-full bg-primary/70" />
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                              <span className="text-xs font-medium">{event.scope === "project" ? projectEventLabel(event.event_type) : taskEventLabel(event.event_type)}</span>
                              <span className="text-[10px] text-muted-foreground">by {taskActorLabel(event.actor)}</span>
                              {decision && <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] capitalize">{decision}</span>}
                              <time className="ml-auto text-[10px] text-muted-foreground" dateTime={event.created_at}>
                                {new Date(event.created_at).toLocaleString()}
                              </time>
                            </div>
                            <p className="mt-0.5 truncate text-[11px] text-muted-foreground">{detail}</p>
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                ) : (
                  <p className="mt-4 text-xs text-muted-foreground">No project or task activity has been recorded for this project yet.</p>
                )}
              </section>
            </section>
          </div>
        )}
      </div>
    </main>
  );
}
