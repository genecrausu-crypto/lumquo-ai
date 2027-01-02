import { randomUUID } from "node:crypto";
import postgres from "postgres";

const databaseUrl = process.env["DATABASE_URL"];
if (!databaseUrl) throw new Error("DATABASE_URL is required for the migration test.");

const sql = postgres(databaseUrl, { max: 1 });
const migrationPath = "supabase/migrations/20261225130000_create_shared_agent_workspace.sql";
const budgetMigrationPath = "supabase/migrations/20261225140000_agent_usage_budget.sql";
const projectHistoryMigrationPath = "supabase/migrations/20261226190000_agent_project_history.sql";
const projectFileRestoreMigrationPath = "supabase/migrations/20261226200000_agent_project_file_restore.sql";
const projectArchiveGuardMigrationPath = "supabase/migrations/20261226210000_agent_project_archive_guards.sql";
const projectRequirementsDecisionMigrationPath = "supabase/migrations/20261226220000_agent_project_requirements_decisions.sql";
const artifactVersionGuardMigrationPath = "supabase/migrations/20261226230000_agent_artifact_version_guard.sql";
const atomicBlueprintPlanMigrationPath = "supabase/migrations/20261226233000_agent_blueprint_atomic_plan.sql";
const projectArtifactStorageMigrationPath = "supabase/migrations/20261226234000_agent_project_artifact_storage.sql";
const desktopBridgePairingMigrationPath = "supabase/migrations/20261227120000_create_desktop_bridge_pairing.sql";
const desktopBridgeApprovalMigrationPath = "supabase/migrations/20261227130000_desktop_bridge_approval_and_revocation.sql";
const desktopBridgeChallengeApiMigrationPath = "supabase/migrations/20261227140000_desktop_bridge_challenge_api.sql";
const desktopBridgeDeviceAuthMigrationPath = "supabase/migrations/20261227150000_authenticate_desktop_bridge_devices.sql";
const executionSessionsMigrationPath = "supabase/migrations/20261227160000_agent_execution_sessions.sql";
const executionTaskLeasesMigrationPath = "supabase/migrations/20261228120000_agent_execution_task_leases.sql";
const executionSessionProgressionMigrationPath = "supabase/migrations/20261228130000_agent_execution_session_progression.sql";
const executionNextTaskMigrationPath = "supabase/migrations/20261228140000_agent_execution_next_task.sql";
const terminalTransitionMigrationPath = "supabase/migrations/20261228150000_agent_execution_terminal_transitions.sql";
const sessionPlanScopeMigrationPath = "supabase/migrations/20261228160000_agent_execution_plan_scope.sql";
const executionTaskFileReadMigrationPath = "supabase/migrations/20261228170000_agent_execution_task_file_read.sql";
const executionTaskResultContractMigrationPath = "supabase/migrations/20261228180000_agent_execution_task_result_contract.sql";
const executionTaskRetryMigrationPath = "supabase/migrations/20261228190000_agent_execution_bounded_retries.sql";

try {
  await sql.unsafe("CREATE ROLE anon NOLOGIN");
  await sql.unsafe("CREATE ROLE authenticated NOLOGIN");
  await sql.unsafe("CREATE ROLE service_role NOLOGIN BYPASSRLS");
  await sql.unsafe("CREATE SCHEMA auth");
  await sql.unsafe("CREATE SCHEMA storage");
  await sql.unsafe("CREATE TABLE storage.buckets (id text PRIMARY KEY, name text NOT NULL, public boolean NOT NULL DEFAULT false, file_size_limit bigint, allowed_mime_types text[])");
  await sql.unsafe("CREATE TABLE storage.objects (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), bucket_id text NOT NULL, name text NOT NULL, UNIQUE (bucket_id, name))");
  await sql.unsafe("ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY");
  await sql.unsafe("CREATE FUNCTION storage.foldername(name text) RETURNS text[] LANGUAGE sql IMMUTABLE AS $folder$ SELECT CASE WHEN array_length(string_to_array(name, '/'), 1) > 1 THEN (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] ELSE ARRAY[]::text[] END $folder$");
  await sql.unsafe("GRANT USAGE ON SCHEMA storage TO authenticated");
  await sql.unsafe("GRANT SELECT ON storage.objects, storage.buckets TO authenticated");
  await sql.unsafe("CREATE TABLE auth.users (id uuid PRIMARY KEY)");
  await sql.unsafe(
    "CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS 'SELECT nullif(current_setting(''request.jwt.claim.sub'', true), '''')::uuid'",
  );
  await sql.unsafe("GRANT USAGE ON SCHEMA auth TO authenticated");
  await sql.unsafe("CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $role$ SELECT current_setting('request.jwt.claim.role', true) $role$");
  await sql.unsafe("GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated");
  await sql.unsafe("GRANT USAGE ON SCHEMA auth TO service_role");
  await sql.unsafe("GRANT EXECUTE ON FUNCTION auth.role() TO service_role");

  await sql.file(migrationPath);
  await sql.file(budgetMigrationPath);
  await sql.file(projectHistoryMigrationPath);
  await sql.file(projectFileRestoreMigrationPath);
  await sql.file(projectArchiveGuardMigrationPath);
  await sql.file(projectRequirementsDecisionMigrationPath);
  await sql.file(artifactVersionGuardMigrationPath);
  await sql.file(atomicBlueprintPlanMigrationPath);
  await sql.file(projectArtifactStorageMigrationPath);
  await sql.file(desktopBridgePairingMigrationPath);
  await sql.file(desktopBridgeApprovalMigrationPath);
  await sql.file(desktopBridgeChallengeApiMigrationPath);
  await sql.file(desktopBridgeDeviceAuthMigrationPath);
  await sql.file(executionSessionsMigrationPath);
  await sql.file(executionTaskLeasesMigrationPath);
  await sql.file(executionSessionProgressionMigrationPath);
  await sql.file(executionNextTaskMigrationPath);
  await sql.file(terminalTransitionMigrationPath);
  await sql.file(sessionPlanScopeMigrationPath);
  await sql.file(executionTaskFileReadMigrationPath);
  await sql.file(executionTaskResultContractMigrationPath);
  await sql.file(executionTaskRetryMigrationPath);

  const userId = randomUUID();
  const otherUserId = randomUUID();
  const projectId = randomUUID();
  const dependencyId = randomUUID();
  const taskId = randomUUID();
  const lumquoDependencyId = randomUUID();
  const lumquoTaskId = randomUUID();
  const codeTaskId = randomUUID();
  const codeTaskV2Id = randomUUID();
  await sql`INSERT INTO auth.users (id) VALUES (${userId}), (${otherUserId})`;
  await sql`
    INSERT INTO storage.objects (bucket_id, name)
    VALUES
      ('agent-project-artifacts', ${userId} || '/' || ${projectId} || '/own-file.pdf'),
      ('agent-project-artifacts', ${otherUserId} || '/' || ${projectId} || '/other-user-file.pdf')
  `;

  await sql.begin(async (tx) => {
    await tx.unsafe("SET LOCAL ROLE authenticated");
    await tx`SELECT set_config('request.jwt.claim.sub', ${userId}, true)`;
    const artifactBucket = await tx`
      SELECT public, file_size_limit, allowed_mime_types
      FROM storage.buckets WHERE id = 'agent-project-artifacts'
    `;
    if (artifactBucket.length !== 1 || artifactBucket[0]?.public !== false
      || Number(artifactBucket[0]?.file_size_limit) !== 10485760
      || !artifactBucket[0]?.allowed_mime_types.includes("application/pdf")) {
      throw new Error("The private project artifact bucket configuration is incorrect.");
    }
    const ownArtifactPath = `${userId}/${projectId}/own-file.pdf`;
    const ownArtifactVisible = await tx`
      SELECT count(*)::integer AS count FROM storage.objects
      WHERE bucket_id = 'agent-project-artifacts' AND name = ${ownArtifactPath}
    `;
    const otherArtifactVisible = await tx`
      SELECT count(*)::integer AS count FROM storage.objects
      WHERE bucket_id = 'agent-project-artifacts'
        AND name = ${otherUserId} || '/' || ${projectId} || '/other-user-file.pdf'
    `;
    if (ownArtifactVisible[0]?.count !== 1 || otherArtifactVisible[0]?.count !== 0) {
      throw new Error("Project artifact storage RLS did not isolate users' private files.");
    }

    await tx`
      INSERT INTO public.agent_projects (id, user_id, title)
      VALUES (${projectId}, ${userId}, 'Migration test project')
    `;

    const bridgeTables = await tx`
      SELECT
        has_table_privilege('authenticated', 'public.desktop_pairing_challenges', 'SELECT') AS can_read_challenges,
        has_table_privilege('authenticated', 'public.desktop_bridge_devices', 'SELECT') AS can_read_devices,
        has_table_privilege('authenticated', 'public.desktop_bridge_device_events', 'SELECT') AS can_read_events,
        has_table_privilege('service_role', 'public.desktop_pairing_challenges', 'INSERT') AS server_can_create_challenges,
        has_table_privilege('service_role', 'public.desktop_bridge_devices', 'INSERT') AS server_can_create_devices,
        has_table_privilege('service_role', 'public.desktop_bridge_device_events', 'INSERT') AS server_can_audit,
        has_table_privilege('service_role', 'public.desktop_bridge_device_events', 'UPDATE') AS server_can_rewrite_audit
    `;
    const bridgeAccess = bridgeTables[0];
    if (bridgeAccess?.can_read_challenges || bridgeAccess?.can_read_devices || bridgeAccess?.can_read_events
        || !bridgeAccess?.server_can_create_challenges || !bridgeAccess?.server_can_create_devices || !bridgeAccess?.server_can_audit || bridgeAccess?.server_can_rewrite_audit)
      throw new Error("Desktop bridge tables are not restricted to trusted server code.");

    const challengeId = randomUUID();
    const deviceId = randomUUID();
    const challengeHash = Buffer.from("a".repeat(64), "hex");
    const deviceCredentialHash = Buffer.from("b".repeat(64), "hex");
    await tx.unsafe("SET LOCAL ROLE service_role");
    await tx`
      INSERT INTO public.desktop_pairing_challenges (
        id, user_id, project_id, challenge_hash, device_label, requested_scopes, expires_at
      ) VALUES (
        ${challengeId}, ${userId}, ${projectId}, ${challengeHash}, 'Blender workstation',
        ARRAY['scene:read', 'scene:write', 'artifact:read'], now() + interval '10 minutes'
      )
    `;
    await tx`
      INSERT INTO public.desktop_bridge_devices (
        id, user_id, project_id, label, credential_hash, scopes, expires_at
      ) VALUES (
        ${deviceId}, ${userId}, ${projectId}, 'Blender workstation',
        ${deviceCredentialHash}, ARRAY['scene:read', 'scene:write', 'artifact:read'],
        now() + interval '30 days'
      )
    `;
    await tx`
      INSERT INTO public.desktop_bridge_device_events (
        user_id, project_id, device_id, event_type, metadata
      ) VALUES (
        ${userId}, ${projectId}, ${deviceId}, 'paired',
        '{"transport":"https","credential_persisted":"hash_only"}'::jsonb
      )
    `;
    const deviceAuthPrivileges = await tx`
      SELECT
        has_function_privilege('service_role', 'public.authenticate_desktop_bridge_device(bytea)', 'EXECUTE') AS server_can_authenticate,
        has_function_privilege('authenticated', 'public.authenticate_desktop_bridge_device(bytea)', 'EXECUTE') AS user_can_authenticate
    `;
    if (!deviceAuthPrivileges[0]?.server_can_authenticate || deviceAuthPrivileges[0]?.user_can_authenticate)
      throw new Error("Desktop device authentication is not restricted to trusted server code.");
    const authenticatedDevice = await tx`
      SELECT * FROM public.authenticate_desktop_bridge_device(${deviceCredentialHash})
    `;
    const deviceLastSeen = await tx`
      SELECT last_seen_at FROM public.desktop_bridge_devices WHERE id = ${deviceId}
    `;
    if (authenticatedDevice.length !== 1 || authenticatedDevice[0]?.device_id !== deviceId || !deviceLastSeen[0]?.last_seen_at)
      throw new Error("A valid desktop credential did not authenticate and update its last-seen timestamp.");

    await tx.unsafe("SET LOCAL ROLE authenticated");

    const approvedCredentialHash = Buffer.from("c".repeat(64), "hex");
    const approvalChallengeHash = Buffer.from("d".repeat(64), "hex");
    const createdChallenge = await tx`
      SELECT * FROM public.create_desktop_bridge_pairing_challenge(
        ${projectId}::uuid, ${approvalChallengeHash}, 'Approved Blender device',
        ARRAY['scene:read', 'scene:write', 'artifact:read']
      )
    `;
    if (createdChallenge.length !== 1 || createdChallenge[0]?.device_label !== "Approved Blender device")
      throw new Error("Authenticated challenge creation did not return the expected safe pairing metadata.");
    const listedDevices = await tx`
      SELECT * FROM public.list_desktop_bridge_devices(${projectId}::uuid)
    `;
    if (!Array.isArray(listedDevices) || listedDevices.some((device) => "credential_hash" in device))
      throw new Error("Device listing exposed a credential hash or failed to return safe device metadata.");
    const approvedDevice = await tx`
      SELECT * FROM public.approve_desktop_bridge_pairing(
        ${approvalChallengeHash}, ${approvedCredentialHash},
        ARRAY['scene:read', 'artifact:read'], now() + interval '7 days'
      )
    `;
    if (approvedDevice.length !== 1
        || approvedDevice[0]?.label !== "Approved Blender device"
        || approvedDevice[0]?.scopes.join(",") !== "scene:read,artifact:read") {
      throw new Error("Explicit desktop pairing approval did not issue the requested restricted device.");
    }
    const approvedDeviceId = approvedDevice[0].device_id as string;
    const revoked = await tx`SELECT public.revoke_desktop_bridge_device(${approvedDeviceId}::uuid) AS revoked`;
    const revokedAgain = await tx`SELECT public.revoke_desktop_bridge_device(${approvedDeviceId}::uuid) AS revoked`;
    if (revoked[0]?.revoked !== true || revokedAgain[0]?.revoked !== false)
      throw new Error("Desktop device revocation was not idempotent.");
    await tx.unsafe("SET LOCAL ROLE service_role");
    const deviceState = await tx`
      SELECT status, revoked_at FROM public.desktop_bridge_devices WHERE id = ${approvedDeviceId}
    `;
    const revokeAudit = await tx`
      SELECT count(*)::integer AS count FROM public.desktop_bridge_device_events
      WHERE device_id = ${approvedDeviceId} AND event_type = 'revoked'
    `;
    if (deviceState[0]?.status !== "revoked" || !deviceState[0]?.revoked_at || revokeAudit[0]?.count !== 1)
      throw new Error("Device revocation did not update access state and append exactly one audit event.");
    await tx.unsafe("SET LOCAL ROLE service_role");
    const revokedDeviceAuth = await tx`
      SELECT * FROM public.authenticate_desktop_bridge_device(${approvedCredentialHash})
    `;
    if (revokedDeviceAuth.length !== 0)
      throw new Error("A revoked desktop credential was still accepted.");

    const expiredDeviceId = randomUUID();
    const expiredCredentialHash = Buffer.from("e".repeat(64), "hex");
    await tx`
      INSERT INTO public.desktop_bridge_devices (
        id, user_id, project_id, label, credential_hash, scopes, status, created_at, expires_at
      ) VALUES (
        ${expiredDeviceId}, ${userId}, ${projectId}, 'Expired Blender workstation',
        ${expiredCredentialHash}, ARRAY['scene:read'], 'active',
        now() - interval '2 days', now() - interval '1 day'
      )
    `;
    const expiredDeviceAuth = await tx`
      SELECT * FROM public.authenticate_desktop_bridge_device(${expiredCredentialHash})
    `;
    const expiredDeviceState = await tx`
      SELECT status FROM public.desktop_bridge_devices WHERE id = ${expiredDeviceId}
    `;
    const expiredDeviceAudit = await tx`
      SELECT count(*)::integer AS count FROM public.desktop_bridge_device_events
      WHERE device_id = ${expiredDeviceId} AND event_type = 'expired'
    `;
    if (expiredDeviceAuth.length !== 0 || expiredDeviceState[0]?.status !== "expired"
        || expiredDeviceAudit[0]?.count !== 1)
      throw new Error("An expired desktop credential was accepted or not marked and audited.");
    const unknownCredentialAuth = await tx`
      SELECT * FROM public.authenticate_desktop_bridge_device(${Buffer.from("f".repeat(64), "hex")})
    `;
    if (unknownCredentialAuth.length !== 0)
      throw new Error("An unknown desktop credential was accepted.");

    await tx.unsafe("SET LOCAL ROLE authenticated");

    const atomicPlan = await tx`
      SELECT public.create_agent_blueprint_plan(
        ${projectId}::uuid,
        '[
          {"title":"Blueprint planning","description":"Plan the work.","assigned_to":"chatgpt","priority":5,"output_mode":"text","specialist_role":"planner","depends_on":[]},
          {"title":"Blueprint implementation","description":"Create the first proposal.","assigned_to":"chatgpt","priority":5,"output_mode":"code","specialist_role":"coder","depends_on":[0]},
          {"title":"Blueprint review","description":"Review the proposal.","assigned_to":"human","priority":4,"output_mode":"text","specialist_role":"qa","depends_on":[1]}
        ]'::jsonb
      ) AS result
    `;
    const planResult = atomicPlan[0]?.result;
    if (planResult?.count !== 3 || !Array.isArray(planResult.tasks) || planResult.tasks.length !== 3)
      throw new Error("The atomic blueprint RPC did not return all created tasks.");
    const blueprintTaskIds = planResult.tasks.map((task: { id: string }) => task.id);
    const savedBlueprintTasks = await tx`
      SELECT title, assigned_to, input FROM public.agent_tasks
      WHERE id = ANY(${blueprintTaskIds}::uuid[])
    `;
    if (savedBlueprintTasks.length !== 3
        || !savedBlueprintTasks.some((task) => task.title === "Blueprint implementation"
          && task.assigned_to === "chatgpt"
          && task.input.output_mode === "code"
          && task.input.specialist_role === "coder"))
      throw new Error("The atomic blueprint plan did not preserve assignees and specialist output metadata.");
    const blueprintDependencyCount = await tx`
      SELECT count(*)::integer AS count FROM public.agent_task_dependencies
      WHERE task_id = ANY(${blueprintTaskIds}::uuid[])
    `;
    if (blueprintDependencyCount[0]?.count !== 2)
      throw new Error("The atomic blueprint plan did not create every prerequisite link.");
    const blueprintCreatedEventCount = await tx`
      SELECT count(*)::integer AS count FROM public.agent_task_events
      WHERE task_id = ANY(${blueprintTaskIds}::uuid[]) AND event_type = 'created'
    `;
    if (blueprintCreatedEventCount[0]?.count !== 3)
      throw new Error("The atomic blueprint plan did not create task audit events.");

const createdProjectEvents = await tx`
      SELECT actor, event_type, payload
      FROM public.agent_project_events
      WHERE project_id = ${projectId}
      ORDER BY created_at
    `;
    if (createdProjectEvents.length !== 1
        || createdProjectEvents[0].actor !== "human"
        || createdProjectEvents[0].event_type !== "created"
        || createdProjectEvents[0].payload.after?.title !== "Migration test project") {
      throw new Error("Project creation was not recorded in the project history.");
    }

    await tx`
      UPDATE public.agent_projects
      SET description = 'Updated project brief',
          metadata = '{"target_platform":"Roblox","style_guide":"Low-poly"}'::jsonb
      WHERE id = ${projectId}
    `;
    const memoryEvents = await tx`
      SELECT actor, event_type, payload
      FROM public.agent_project_events
      WHERE project_id = ${projectId}
      ORDER BY created_at
    `;
    if (memoryEvents.length !== 2
        || memoryEvents[1].actor !== "human"
        || memoryEvents[1].event_type !== "memory_updated"
        || !memoryEvents[1].payload.changed_fields.includes("metadata")
        || memoryEvents[1].payload.after?.description !== "Updated project brief") {
      throw new Error("Project memory changes were not recorded correctly.");
    }

    await tx`UPDATE public.agent_projects SET updated_at = now() WHERE id = ${projectId}`;
    const noOpCount = await tx`
      SELECT count(*)::integer AS count FROM public.agent_project_events WHERE project_id = ${projectId}
    `;
    if (noOpCount[0]?.count !== 2)
      throw new Error("An update that changed no project data created a spurious history event.");

    await tx`UPDATE public.agent_projects SET status = 'archived' WHERE id = ${projectId}`;
    await tx.unsafe("SET LOCAL ROLE service_role");
    const archivedProjectDeviceAuth = await tx`
      SELECT * FROM public.authenticate_desktop_bridge_device(${deviceCredentialHash})
    `;
    if (archivedProjectDeviceAuth.length !== 0)
      throw new Error("A desktop credential remained valid after its project was archived.");
    await tx.unsafe("SET LOCAL ROLE authenticated");
    await tx`UPDATE public.agent_projects SET status = 'active' WHERE id = ${projectId}`;
    const lifecycle = await tx`
      SELECT event_type FROM public.agent_project_events
      WHERE project_id = ${projectId} ORDER BY created_at
    `;
    if (lifecycle.map((event) => event.event_type).join(",") !== "created,memory_updated,archived,restored")
      throw new Error("Project archive/restore changes were not recorded correctly.");

    await tx`
      INSERT INTO public.agent_tasks (id, project_id, user_id, title, assigned_to)
      VALUES
        (${dependencyId}, ${projectId}, ${userId}, 'Dependency', 'human'),
        (${taskId}, ${projectId}, ${userId}, 'ChatGPT task', 'chatgpt')
    `;
    await tx`
      INSERT INTO public.agent_task_dependencies (project_id, user_id, task_id, depends_on_task_id)
      VALUES (${projectId}, ${userId}, ${taskId}, ${dependencyId})
    `;
    const blockedClaim = await tx`
      SELECT * FROM public.claim_agent_task(${taskId}::uuid, 300)
    `;
    if (blockedClaim.length !== 0)
      throw new Error("A task was claimable before its dependency completed.");
    await tx`UPDATE public.agent_tasks SET status = 'completed' WHERE id = ${dependencyId}`;
    const claim = await tx`
      SELECT * FROM public.claim_agent_task(${taskId}::uuid, 300)
    `;
    if (claim.length !== 1 || claim[0].lease_owner !== "chatgpt")
      throw new Error("The atomic ChatGPT task lease did not work.");

    await tx`
      INSERT INTO public.agent_tasks (id, project_id, user_id, title, assigned_to)
      VALUES
        (${lumquoDependencyId}, ${projectId}, ${userId}, 'Lumquo dependency', 'human'),
        (${lumquoTaskId}, ${projectId}, ${userId}, 'Lumquo task', 'lumquo')
    `;
    await tx`
      INSERT INTO public.agent_task_dependencies (project_id, user_id, task_id, depends_on_task_id)
      VALUES (${projectId}, ${userId}, ${lumquoTaskId}, ${lumquoDependencyId})
    `;
    const blockedLumquoClaim = await tx`
      SELECT * FROM public.claim_lumquo_agent_task(${lumquoTaskId}::uuid, 300)
    `;
    if (blockedLumquoClaim.length !== 0)
      throw new Error("Lumquo claimed a task before its dependency completed.");
    await tx`UPDATE public.agent_tasks SET status = 'completed' WHERE id = ${lumquoDependencyId}`;
    const lumquoClaim = await tx`
      SELECT * FROM public.claim_lumquo_agent_task(${lumquoTaskId}::uuid, 300)
    `;
    if (lumquoClaim.length !== 1 || lumquoClaim[0].lease_owner !== "lumquo")
      throw new Error("The atomic Lumquo task lease did not work.");
    await tx`
      UPDATE public.agent_tasks
      SET lease_expires_at = now() - interval '1 second'
      WHERE id = ${lumquoTaskId}
    `;
    const recoveredLease = await tx`
      SELECT * FROM public.claim_lumquo_agent_task(${lumquoTaskId}::uuid, 300)
    `;
    if (recoveredLease.length !== 1 || recoveredLease[0].lease_owner !== "lumquo")
      throw new Error("Lumquo could not reclaim its expired task lease.");
  });

  let invalidBlueprintRejected = false;
  try {
    await sql.begin(async (tx) => {
      await tx.unsafe("SET LOCAL ROLE authenticated");
      await tx`SELECT set_config('request.jwt.claim.sub', ${userId}, true)`;
      await tx`
        SELECT public.create_agent_blueprint_plan(
          ${projectId}::uuid,
          '[{"title":"Must not persist","description":"","assigned_to":"chatgpt","priority":3,"output_mode":"text","specialist_role":"planner","depends_on":[0]}]'::jsonb
        )
      `;
    });
  } catch (error) {
    const message = error && typeof error === "object" && "message" in error
      ? String((error as { message?: unknown }).message)
      : String(error);
    invalidBlueprintRejected = message.includes("AGENT_BLUEPRINT_INVALID_DEPENDENCY");
    if (!invalidBlueprintRejected) throw error;
  }
  if (!invalidBlueprintRejected)
    throw new Error("The atomic blueprint RPC accepted a self-referencing dependency.");

  const invalidPlanTaskCount = await sql`
    SELECT count(*)::integer AS count FROM public.agent_tasks
    WHERE project_id = ${projectId} AND title = 'Must not persist'
  `;
  if (invalidPlanTaskCount[0]?.count !== 0)
    throw new Error("An invalid blueprint plan left behind a partial task.");

  await sql.begin(async (tx) => {
    await tx.unsafe("SET LOCAL ROLE authenticated");
    await tx`SELECT set_config('request.jwt.claim.sub', ${userId}, true)`;
    await tx`
      INSERT INTO public.agent_tasks (id, project_id, user_id, title, assigned_to, status, input, output)
      VALUES (
        ${codeTaskId}, ${projectId}, ${userId}, 'Generate a source file', 'lumquo', 'review',
        '{"output_mode":"code"}'::jsonb,
        '{"mode":"code","files":[{"path":"src/main.ts","content":"export const ready = true;"}]}'::jsonb
      )
    `;
    const accepted = await tx`SELECT public.accept_agent_code_task(${codeTaskId}::uuid) AS result`;
    if (accepted[0]?.result?.status !== "completed" || accepted[0]?.result?.files?.length !== 1)
      throw new Error("The code proposal was not atomically accepted.");
    const files = await tx`
      SELECT path, content, version, is_current
      FROM public.agent_project_files
      WHERE project_id = ${projectId} AND user_id = ${userId}
    `;
    if (files.length !== 1 || files[0].path !== "src/main.ts" || files[0].content !== "export const ready = true;" || files[0].version !== 1 || files[0].is_current !== true)
      throw new Error("The accepted source file was not persisted correctly.");
    const completed = await tx`SELECT status FROM public.agent_tasks WHERE id = ${codeTaskId}`;
    if (completed[0]?.status !== "completed")
      throw new Error("Accepting code did not complete its task.");

    await tx`
      INSERT INTO public.agent_tasks (id, project_id, user_id, title, assigned_to, status, input, output)
      VALUES (
        ${codeTaskV2Id}, ${projectId}, ${userId}, 'Update a source file', 'lumquo', 'review',
        '{"output_mode":"code"}'::jsonb,
        '{"mode":"code","files":[{"path":"src/main.ts","content":"export const ready = false;"}]}'::jsonb
      )
    `;
    await tx`SELECT public.accept_agent_code_task(${codeTaskV2Id}::uuid)`;
    const versions = await tx`
      SELECT id, version, content, is_current
      FROM public.agent_project_files
      WHERE project_id = ${projectId} AND user_id = ${userId} AND path = 'src/main.ts'
      ORDER BY version
    `;
    if (versions.length !== 2 || versions[0].is_current !== false || versions[1].version !== 2
        || versions[1].content !== "export const ready = false;" || versions[1].is_current !== true)
      throw new Error("Project file versioning did not preserve the previous version and promote the new one.");

    const restored = await tx`
      SELECT public.restore_agent_project_file(${versions[0].id}::uuid) AS result
    `;
    if (restored[0]?.result?.version !== 3
        || restored[0]?.result?.restored_from_version !== 1
        || restored[0]?.result?.is_current !== true) {
      throw new Error("Restoring a previous project file revision did not create a new current version.");
    }
    const restoredVersions = await tx`
      SELECT version, content, is_current
      FROM public.agent_project_files
      WHERE project_id = ${projectId} AND user_id = ${userId} AND path = 'src/main.ts'
      ORDER BY version
    `;
    if (restoredVersions.length !== 3
        || restoredVersions[0].is_current !== false
        || restoredVersions[1].is_current !== false
        || restoredVersions[2].version !== 3
        || restoredVersions[2].content !== "export const ready = true;"
        || restoredVersions[2].is_current !== true) {
      throw new Error("Restoring a previous revision did not preserve old content and create a new current version.");
    }
  });

  const unsafeProposalPaths = [
    "/absolute.ts",
    "../escape.ts",
    "src/../escape.ts",
    "src/.env",
    "src/.env.local",
    "node_modules/pkg/index.js",
    "src/node_modules/pkg/index.js",
    "src/.git/config",
    "src//main.ts",
    "src/",
  ];
  for (const [index, invalidPath] of unsafeProposalPaths.entries()) {
    const invalidTaskId = randomUUID();
    let rejected = false;
    try {
      await sql.begin(async (tx) => {
        await tx.unsafe("SET LOCAL ROLE authenticated");
        await tx`SELECT set_config('request.jwt.claim.sub', ${userId}, true)`;
        const output = {
          mode: "code",
          files: [{ path: invalidPath, content: "export const unsafe = true;" }],
        };
        await tx`
          INSERT INTO public.agent_tasks (id, project_id, user_id, title, assigned_to, status, input, output)
          VALUES (
            ${invalidTaskId}, ${projectId}, ${userId}, ${"Reject unsafe path " + index}, 'chatgpt', 'review',
            '{"output_mode":"code"}'::jsonb, ${tx.json(output)}
          )
        `;
        await tx`SELECT public.accept_agent_code_task(${invalidTaskId}::uuid)`;
      });
    } catch (error) {
      rejected = error instanceof Error && error.message.includes("invalid path or content size");
      if (!rejected) throw error;
    }
    if (!rejected) throw new Error("An unsafe project file path was accepted: " + invalidPath);
  }

  const duplicatePathTaskId = randomUUID();
  let duplicatePathsRejected = false;
  try {
    await sql.begin(async (tx) => {
      await tx.unsafe("SET LOCAL ROLE authenticated");
      await tx`SELECT set_config('request.jwt.claim.sub', ${userId}, true)`;
      const output = {
        mode: "code",
        files: [
          { path: "src/Main.ts", content: "export const first = true;" },
          { path: "src/main.ts", content: "export const second = true;" },
        ],
      };
      await tx`
        INSERT INTO public.agent_tasks (id, project_id, user_id, title, assigned_to, status, input, output)
        VALUES (
          ${duplicatePathTaskId}, ${projectId}, ${userId}, 'Reject duplicate paths', 'chatgpt', 'review',
          '{"output_mode":"code"}'::jsonb, ${tx.json(output)}
        )
      `;
      await tx`SELECT public.accept_agent_code_task(${duplicatePathTaskId}::uuid)`;
    });
  } catch (error) {
    duplicatePathsRejected = error instanceof Error
      && error.message.includes("same file path more than once");
    if (!duplicatePathsRejected) throw error;
  }
  if (!duplicatePathsRejected)
    throw new Error("A code proposal with case-insensitive duplicate paths was accepted.");

  await sql.begin(async (tx) => {
    await tx.unsafe("SET LOCAL ROLE authenticated");
    await tx`SELECT set_config('request.jwt.claim.sub', ${otherUserId}, true)`;
    const visible = await tx`SELECT id FROM public.agent_projects`;
    if (visible.length !== 0)
      throw new Error("RLS exposed another user's project.");
    const visibleFiles = await tx`SELECT id FROM public.agent_project_files`;
    if (visibleFiles.length !== 0)
      throw new Error("RLS exposed another user's project files.");
    const visibleProjectEvents = await tx`SELECT id FROM public.agent_project_events`;
    if (visibleProjectEvents.length !== 0)
      throw new Error("RLS exposed another user's project history.");
    const visibleRequirements = await tx`SELECT id FROM public.agent_project_requirements`;
    if (visibleRequirements.length !== 0)
      throw new Error("RLS exposed another user's project requirements.");
    const visibleDecisions = await tx`SELECT id FROM public.agent_project_decisions`;
    if (visibleDecisions.length !== 0)
      throw new Error("RLS exposed another user's project decisions.");
  });

  let disabledBudgetRejected = false;
  try {
    await sql.begin(async (tx) => {
      await tx.unsafe("SET LOCAL ROLE service_role");
      await tx`SELECT set_config('request.jwt.claim.role', 'service_role', true)`;
      await tx`SELECT public.reserve_agent_usage(${otherUserId}::uuid, NULL, NULL, 'openrouter', 'text_generation', 1000, 'disabled-budget-test', 900)`;
    });
  } catch (error) {
    disabledBudgetRejected = error instanceof Error && error.message.includes("USAGE_BUDGET_DISABLED");
  }
  if (!disabledBudgetRejected) throw new Error("A user without an enabled budget was allowed to reserve paid usage.");

  const reservationIds = await sql.begin(async (tx) => {
    await tx.unsafe("SET LOCAL ROLE service_role");
    await tx`SELECT set_config('request.jwt.claim.role', 'service_role', true)`;
    await tx`INSERT INTO public.agent_usage_budgets (user_id, enabled, per_run_limit_micro_usd, daily_limit_micro_usd, monthly_limit_micro_usd) VALUES (${userId}, true, 1000000, 2000000, 5000000)`;
    const first = await tx`SELECT public.reserve_agent_usage(${userId}::uuid, ${projectId}::uuid, ${taskId}::uuid, 'openrouter', 'text_generation', 1000000, 'test-run-reservation-1', 900) AS result`;
    const firstId = first[0]?.result?.reservation_id;
    if (!firstId) throw new Error("The first usage reservation was not created.");
    const replay = await tx`SELECT public.reserve_agent_usage(${userId}::uuid, ${projectId}::uuid, ${taskId}::uuid, 'openrouter', 'text_generation', 1000000, 'test-run-reservation-1', 900) AS result`;
    if (replay[0]?.result?.reservation_id !== firstId || replay[0]?.result?.idempotent_replay !== true) throw new Error("Usage reservation idempotency did not return the existing reservation.");
    const second = await tx`SELECT public.reserve_agent_usage(${userId}::uuid, ${projectId}::uuid, ${taskId}::uuid, 'vercel_sandbox', 'sandbox_build', 1000000, 'test-run-reservation-2', 900) AS result`;
    const secondId = second[0]?.result?.reservation_id;
    if (!secondId) throw new Error("The second usage reservation was not created.");
    return { firstId, secondId };
  });

  let dailyLimitRejected = false;
  try {
    await sql.begin(async (tx) => {
      await tx.unsafe("SET LOCAL ROLE service_role");
      await tx`SELECT set_config('request.jwt.claim.role', 'service_role', true)`;
      await tx`SELECT public.reserve_agent_usage(${userId}::uuid, ${projectId}::uuid, ${taskId}::uuid, 'openrouter', 'text_generation', 1, 'test-run-reservation-3', 900)`;
    });
  } catch (error) {
    dailyLimitRejected = error instanceof Error && error.message.includes("DAILY_USAGE_BUDGET_EXCEEDED");
  }
  if (!dailyLimitRejected) throw new Error("The daily usage ceiling did not reject an over-budget reservation.");

  await sql.begin(async (tx) => {
    await tx.unsafe("SET LOCAL ROLE service_role");
    await tx`SELECT set_config('request.jwt.claim.role', 'service_role', true)`;
    const released = await tx`SELECT public.release_agent_usage(${reservationIds.secondId}::uuid) AS released`;
    if (released[0]?.released !== true) throw new Error("The usage reservation could not be released.");
    const next = await tx`SELECT public.reserve_agent_usage(${userId}::uuid, ${projectId}::uuid, ${taskId}::uuid, 'openrouter', 'text_generation', 1000000, 'test-run-reservation-4', 900) AS result`;
    if (!next[0]?.result?.reservation_id) throw new Error("Releasing a reservation did not free the budget.");
    const settled = await tx`SELECT public.settle_agent_usage(${reservationIds.firstId}::uuid, 750000) AS result`;
    if (settled[0]?.result?.status !== "settled" || settled[0]?.result?.actual_micro_usd !== 750000) throw new Error("Actual usage was not settled against its reservation.");
  });
  let cycleRejected = false;
  try {
    await sql.begin(async (tx) => {
      await tx.unsafe("SET LOCAL ROLE authenticated");
      await tx`SELECT set_config('request.jwt.claim.sub', ${userId}, true)`;
      await tx`
        INSERT INTO public.agent_task_dependencies (project_id, user_id, task_id, depends_on_task_id)
        VALUES (${projectId}, ${userId}, ${dependencyId}, ${taskId})
      `;
    });
  } catch (error) {
    cycleRejected = error instanceof Error && error.message.includes("Task dependency would create a cycle");
    if (!cycleRejected) throw error;
  }
  if (!cycleRejected) throw new Error("The task dependency trigger allowed a cycle.");

  const requirementId = randomUUID();
  const decisionId = randomUUID();
  const supersedingDecisionId = randomUUID();

  await sql.begin(async (tx) => {
    await tx.unsafe("SET LOCAL ROLE authenticated");
    await tx`SELECT set_config('request.jwt.claim.sub', ${userId}, true)`;
    await tx`
      INSERT INTO public.agent_project_requirements (
        id, project_id, user_id, title, description, category, priority, acceptance_criteria
      )
      VALUES (
        ${requirementId}, ${projectId}, ${userId}, 'Multiplayer authority',
        'The server remains authoritative for player movement.',
        'security', 'must', ARRAY['Server validates all movement changes', 'Invalid updates are rejected']
      )
    `;
    await tx`
      INSERT INTO public.agent_project_decisions (
        id, project_id, user_id, title, decision, rationale, alternatives
      )
      VALUES (
        ${decisionId}, ${projectId}, ${userId}, 'Movement validation',
        'Validate movement on the server.',
        'The client must not control authoritative player state.',
        ARRAY['Trust the client', 'Use server validation']
      )
    `;
    await tx`
      UPDATE public.agent_project_requirements
      SET status = 'accepted', priority = 'must'
      WHERE id = ${requirementId}
    `;
    const requirement = await tx`
      SELECT status, priority, acceptance_criteria
      FROM public.agent_project_requirements WHERE id = ${requirementId}
    `;
    if (requirement[0]?.status !== 'accepted'
        || requirement[0]?.priority !== 'must'
        || requirement[0]?.acceptance_criteria.length !== 2)
      throw new Error("Structured project requirement create/update did not persist correctly.");

    await tx`
      INSERT INTO public.agent_project_decisions (
        id, project_id, user_id, title, decision, rationale, supersedes_id
      )
      VALUES (
        ${supersedingDecisionId}, ${projectId}, ${userId}, 'Movement validation',
        'Validate movement and speed on the server.',
        'The updated version adds speed checks.',
        ${decisionId}
      )
    `;
    const decisions = await tx`
      SELECT id, supersedes_id FROM public.agent_project_decisions
      WHERE project_id = ${projectId} ORDER BY created_at, id
    `;
    if (decisions.length !== 2
        || !decisions.some((item) => item.id === supersedingDecisionId && item.supersedes_id === decisionId))
      throw new Error("The project decision log did not preserve the superseding relationship.");
  });

  let decisionMutationRejected = false;
  try {
    await sql.begin(async (tx) => {
      await tx.unsafe("SET LOCAL ROLE authenticated");
      await tx`SELECT set_config('request.jwt.claim.sub', ${userId}, true)`;
      await tx`UPDATE public.agent_project_decisions SET decision = 'rewritten' WHERE id = ${decisionId}`;
    });
  } catch (error) {
    decisionMutationRejected = error instanceof Error && (
      error.message.includes("permission denied")
      || ("code" in error && error.code === "42501")
    );
    if (!decisionMutationRejected) throw error;
  }
  if (!decisionMutationRejected)
    throw new Error("An immutable project decision could be edited in place.");

  // A project artifact name must receive one unique, increasing revision number.
  const versionedArtifactName = "Atomic version test";
  await sql.begin(async (tx) => {
    await tx.unsafe("SET LOCAL ROLE authenticated");
    await tx`SELECT set_config('request.jwt.claim.sub', ${userId}, true)`;
    await tx`
      INSERT INTO public.agent_artifacts (project_id, user_id, name, external_url, version)
      VALUES (${projectId}, ${userId}, ${versionedArtifactName}, 'https://example.com/artifact-v1', 1)
    `;
  });

  let duplicateArtifactVersionRejected = false;
  try {
    await sql.begin(async (tx) => {
      await tx.unsafe("SET LOCAL ROLE authenticated");
      await tx`SELECT set_config('request.jwt.claim.sub', ${userId}, true)`;
      await tx`
        INSERT INTO public.agent_artifacts (project_id, user_id, name, external_url, version)
        VALUES (${projectId}, ${userId}, ${versionedArtifactName}, 'https://example.com/artifact-duplicate', 1)
      `;
    });
  } catch (error) {
    duplicateArtifactVersionRejected =
      typeof error === "object" && error !== null && "code" in error && error.code === "23505";
    if (!duplicateArtifactVersionRejected) throw error;
  }
  if (!duplicateArtifactVersionRejected)
    throw new Error("The artifact version guard allowed two revisions with the same project, name and version.");

  await sql.begin(async (tx) => {
    await tx.unsafe("SET LOCAL ROLE authenticated");
    await tx`SELECT set_config('request.jwt.claim.sub', ${userId}, true)`;
    await tx`
      INSERT INTO public.agent_artifacts (project_id, user_id, name, external_url, version)
      VALUES (${projectId}, ${userId}, ${versionedArtifactName}, 'https://example.com/artifact-v2', 2)
    `;
  });
  const artifactVersions = await sql`
    SELECT version FROM public.agent_artifacts
    WHERE project_id = ${projectId} AND name = ${versionedArtifactName}
    ORDER BY version
  `;
  if (artifactVersions.map((row) => row.version).join(",") !== "1,2")
    throw new Error("The artifact version guard did not preserve the increasing version history.");

  const archivedTaskId = randomUUID();
  const archivedCodeTaskId = randomUUID();
  await sql.begin(async (tx) => {
    await tx.unsafe("SET LOCAL ROLE authenticated");
    await tx`SELECT set_config('request.jwt.claim.sub', ${userId}, true)`;
    await tx`
      INSERT INTO public.agent_tasks (id, project_id, user_id, title, assigned_to, status)
      VALUES (${archivedTaskId}, ${projectId}, ${userId}, 'Archived queued task', 'chatgpt', 'queued')
    `;
    await tx`
      INSERT INTO public.agent_tasks (id, project_id, user_id, title, assigned_to, status, input, output)
      VALUES (
        ${archivedCodeTaskId}, ${projectId}, ${userId}, 'Archived code proposal', 'chatgpt', 'review',
        '{"output_mode":"code"}'::jsonb,
        '{"mode":"code","files":[{"path":"src/archive.ts","content":"export const archived = true;"}]}'::jsonb
      )
    `;
    await tx`UPDATE public.agent_tasks SET lease_expires_at = now() - interval '1 second' WHERE id = ${lumquoTaskId}`;
    await tx`UPDATE public.agent_projects SET status = 'archived' WHERE id = ${projectId}`;
  });

  await sql.begin(async (tx) => {
    await tx.unsafe("SET LOCAL ROLE authenticated");
    await tx`SELECT set_config('request.jwt.claim.sub', ${userId}, true)`;
    const claim = await tx`SELECT * FROM public.claim_agent_task(${archivedTaskId}::uuid, 300)`;
    if (claim.length !== 0) throw new Error("ChatGPT claimed a task from an archived project.");
    const lumquoClaim = await tx`SELECT * FROM public.claim_lumquo_agent_task(${lumquoTaskId}::uuid, 300)`;
    if (lumquoClaim.length !== 0) throw new Error("Lumquo claimed a task from an archived project.");
  });

  const assertArchivedMutationRejected = async (label: string, query: string, params: unknown[] = []) => {
    let rejected = false;
    try {
      await sql.begin(async (tx) => {
        await tx.unsafe("SET LOCAL ROLE authenticated");
        await tx`SELECT set_config('request.jwt.claim.sub', ${userId}, true)`;
        await tx.unsafe(query, params);
      });
    } catch (error) {
      rejected = error instanceof Error && error.message.includes("ARCHIVED_PROJECT_READ_ONLY");
      if (!rejected) throw error;
    }
    if (!rejected) throw new Error("Archived project accepted a direct database mutation: " + label);
  };

  await assertArchivedMutationRejected(
    "project description update",
    "UPDATE public.agent_projects SET description = 'bypass' WHERE id = $1",
    [projectId],
  );
  await assertArchivedMutationRejected(
    "task insert",
    "INSERT INTO public.agent_tasks (id, project_id, user_id, title, assigned_to) VALUES ($1, $2, $3, 'bypass', 'chatgpt')",
    [randomUUID(), projectId, userId],
  );
  await assertArchivedMutationRejected(
    "task update",
    "UPDATE public.agent_tasks SET priority = 5 WHERE id = $1",
    [archivedTaskId],
  );
  await assertArchivedMutationRejected(
    "dependency insert",
    "INSERT INTO public.agent_task_dependencies (project_id, user_id, task_id, depends_on_task_id) VALUES ($1, $2, $3, $4)",
    [projectId, userId, archivedTaskId, dependencyId],
  );
  await assertArchivedMutationRejected(
    "artifact insert",
    "INSERT INTO public.agent_artifacts (project_id, user_id, name, external_url) VALUES ($1, $2, 'bypass', 'https://example.com/archive-test')",
    [projectId, userId],
  );
  await assertArchivedMutationRejected(
    "project file insert",
    "INSERT INTO public.agent_project_files (project_id, task_id, user_id, path, content, version) VALUES ($1, $2, $3, 'src/bypass.ts', 'export const bypass = true;', 1)",
    [projectId, archivedTaskId, userId],
  );
  await assertArchivedMutationRejected(
    "requirement insert",
    "INSERT INTO public.agent_project_requirements (project_id, user_id, title) VALUES ($1, $2, 'bypass')",
    [projectId, userId],
  );
  await assertArchivedMutationRejected(
    "requirement update",
    "UPDATE public.agent_project_requirements SET status = 'satisfied' WHERE id = $1",
    [requirementId],
  );
  await assertArchivedMutationRejected(
    "decision insert",
    "INSERT INTO public.agent_project_decisions (project_id, user_id, title, decision) VALUES ($1, $2, 'bypass', 'bypass')",
    [projectId, userId],
  );
  await assertArchivedMutationRejected(
    "task event insert",
    "INSERT INTO public.agent_task_events (project_id, task_id, user_id, actor, event_type, payload) VALUES ($1, $2, $3, 'human', 'reviewed', '{}'::jsonb)",
    [projectId, archivedTaskId, userId],
  );

  let archivedCodeRejected = false;
  try {
    await sql.begin(async (tx) => {
      await tx.unsafe("SET LOCAL ROLE authenticated");
      await tx`SELECT set_config('request.jwt.claim.sub', ${userId}, true)`;
      await tx`SELECT public.accept_agent_code_task(${archivedCodeTaskId}::uuid)`;
    });
  } catch (error) {
    archivedCodeRejected = error instanceof Error && error.message.includes("ARCHIVED_PROJECT_READ_ONLY");
    if (!archivedCodeRejected) throw error;
  }
  if (!archivedCodeRejected)
    throw new Error("A code proposal was accepted after its project was archived.");

  let archivedRestoreRejected = false;
  try {
    await sql.begin(async (tx) => {
      await tx.unsafe("SET LOCAL ROLE authenticated");
      await tx`SELECT set_config('request.jwt.claim.sub', ${userId}, true)`;
      const source = await tx`
        SELECT id FROM public.agent_project_files
        WHERE project_id = ${projectId} AND path = 'src/main.ts'
        ORDER BY version LIMIT 1
      `;
      await tx`SELECT public.restore_agent_project_file(${source[0].id}::uuid)`;
    });
  } catch (error) {
    archivedRestoreRejected = error instanceof Error && error.message.includes("ARCHIVED_PROJECT_READ_ONLY");
    if (!archivedRestoreRejected) throw error;
  }
  if (!archivedRestoreRejected)
    throw new Error("A project file revision was restored after its project was archived.");

  await sql.begin(async (tx) => {
    await tx.unsafe("SET LOCAL ROLE authenticated");
    await tx`SELECT set_config('request.jwt.claim.sub', ${userId}, true)`;
    await tx`UPDATE public.agent_projects SET status = 'active' WHERE id = ${projectId}`;
    const restored = await tx`
      SELECT status, description FROM public.agent_projects WHERE id = ${projectId}
    `;
    if (restored[0]?.status !== "active")
      throw new Error("Restoring a project did not re-enable project edits.");
    const lifecycle = await tx`
      SELECT event_type FROM public.agent_project_events
      WHERE project_id = ${projectId} ORDER BY created_at DESC LIMIT 2
    `;
    if (lifecycle.map((event) => event.event_type).join(",") !== "restored,archived")
      throw new Error("Archive/restore lifecycle events were not recorded.");
  });

  await sql.begin(async (tx) => {
    await tx.unsafe("SET LOCAL ROLE authenticated");
    await tx`SELECT set_config('request.jwt.claim.sub', ${userId}, true)`;
    await tx`UPDATE public.agent_projects SET description = 'Restored and editable' WHERE id = ${projectId}`;
    const restored = await tx`
      SELECT status, description FROM public.agent_projects WHERE id = ${projectId}
    `;
    if (restored[0]?.status !== "active" || restored[0]?.description !== "Restored and editable")
      throw new Error("Project edits were not re-enabled after restore.");
  });


  // Durable execution sessions: owner confirmation, checkpoint acknowledgements,
  // append-only history, and tenant isolation. These RPCs only persist session state.
  const sessionTests = await sql.begin(async (tx) => {
    await tx.unsafe("SET LOCAL ROLE authenticated");
    await tx.unsafe("SELECT set_config('request.jwt.claim.sub', $1, true)", [userId]);
    const sessionTaskId = randomUUID();
    await tx.unsafe(
      "INSERT INTO public.agent_tasks (id, project_id, user_id, title, assigned_to, status) VALUES ($1, $2, $3, 'Session preview task', 'chatgpt', 'queued')",
      [sessionTaskId, projectId, userId],
    );
    await tx.unsafe("UPDATE public.agent_projects SET metadata = jsonb_set(metadata, '{execution_mode}', '\"approval_checkpoints\"'::jsonb, true) WHERE id = $1", [projectId]);
    const approvalStart = await tx.unsafe(
      "SELECT * FROM public.start_agent_execution_session($1::uuid, 'milestone', $2::jsonb, true)",
      [projectId, {
        mode: "approval_checkpoints",
        decision: "pause_for_approval",
        nextWave: [{ id: sessionTaskId, title: "Session preview task", status: "queued", assigned_to: "chatgpt", priority: 3 }],
      }],
    );
    if (approvalStart.length !== 1 || approvalStart[0]?.status !== "paused_approval"
        || approvalStart[0]?.execution_mode !== "approval_checkpoints"
        || approvalStart[0]?.current_wave?.[0] !== sessionTaskId)
      throw new Error("Approval-checkpoint session did not persist its eligible next task wave.");
    let missingApprovalRejected = false;
    try {
      await tx.savepoint(async (sp) => sp.unsafe("SELECT public.resume_agent_execution_session($1::uuid, false, false, 'Owner approval missing')", [approvalStart[0].id]));
    } catch (error) {
      missingApprovalRejected = error instanceof Error && error.message.includes("EXECUTION_SESSION_EXPLICIT_CONFIRMATION_REQUIRED");
      if (!missingApprovalRejected) throw error;
    }
    if (!missingApprovalRejected) throw new Error("Execution session resumed without explicit confirmation.");
    const approved = await tx.unsafe(
      "SELECT * FROM public.resume_agent_execution_session($1::uuid, true, false, 'Owner approved this checkpoint.')",
      [approvalStart[0].id],
    );
    if (approved[0]?.status !== "running" || approved[0]?.checkpoint_acknowledged_by !== userId)
      throw new Error("Owner-approved execution session did not resume with an acknowledgement.");
    const cancelledApproval = await tx.unsafe("SELECT * FROM public.cancel_agent_execution_session($1::uuid, true)", [approvalStart[0].id]);
    if (cancelledApproval[0]?.status !== "cancelled" || !cancelledApproval[0]?.finished_at)
      throw new Error("Execution session cancellation did not persist its terminal state.");

    await tx.unsafe("UPDATE public.agent_projects SET metadata = jsonb_set(metadata, '{execution_mode}', '\"test_checkpoints\"'::jsonb, true) WHERE id = $1", [projectId]);
    const testingStart = await tx.unsafe(
      "SELECT * FROM public.start_agent_execution_session($1::uuid, 'milestone', '{\"mode\":\"test_checkpoints\",\"decision\":\"pause_for_testing\",\"nextWave\":[]}'::jsonb, true)",
      [projectId],
    );
    if (testingStart[0]?.status !== "paused_testing")
      throw new Error("Testing-checkpoint session did not pause for user testing.");
    let failedTestRejected = false;
    try {
      await tx.savepoint(async (sp) => sp.unsafe("SELECT public.resume_agent_execution_session($1::uuid, true, false, 'Testing was not passed.')", [testingStart[0].id]));
    } catch (error) {
      failedTestRejected = error instanceof Error && error.message.includes("EXECUTION_SESSION_TEST_CONFIRMATION_REQUIRED");
      if (!failedTestRejected) throw error;
    }
    if (!failedTestRejected) throw new Error("A testing checkpoint resumed without a passing test acknowledgement.");
    const tested = await tx.unsafe(
      "SELECT * FROM public.resume_agent_execution_session($1::uuid, true, true, 'Manual acceptance checks passed successfully.')",
      [testingStart[0].id],
    );
    if (tested[0]?.status !== "running" || tested[0]?.checkpoint_acknowledged_at == null)
      throw new Error("A passed testing checkpoint did not resume and record its acknowledgement.");
    await tx.unsafe("SELECT public.cancel_agent_execution_session($1::uuid, true)", [testingStart[0].id]);

    await tx.unsafe("UPDATE public.agent_projects SET metadata = jsonb_set(metadata, '{execution_mode}', '\"autonomous\"'::jsonb, true) WHERE id = $1", [projectId]);
    let mismatchedPlanRejected = false;
    try {
      await tx.savepoint(async (sp) => sp.unsafe(
        "SELECT * FROM public.start_agent_execution_session($1::uuid, 'milestone', $2::jsonb, true)",
        [projectId, { mode: "test_checkpoints", decision: "pause_for_testing", nextWave: [] }],
      ));
    } catch (error) {
      mismatchedPlanRejected = error instanceof Error && error.message.includes("EXECUTION_SESSION_PLAN_POLICY_MISMATCH");
      if (!mismatchedPlanRejected) throw error;
    }
    if (!mismatchedPlanRejected) throw new Error("A stale execution-mode preview was accepted by the session RPC.");

    let ineligibleTaskRejected = false;
    try {
      await tx.savepoint(async (sp) => sp.unsafe(
        "SELECT * FROM public.start_agent_execution_session($1::uuid, 'milestone', $2::jsonb, true)",
        [projectId, { mode: "autonomous", decision: "continue", nextWave: [{ id: randomUUID() }] }],
      ));
    } catch (error) {
      ineligibleTaskRejected = error instanceof Error && error.message.includes("EXECUTION_SESSION_PLAN_CONTAINS_INELIGIBLE_TASK");
      if (!ineligibleTaskRejected) throw error;
    }
    if (!ineligibleTaskRejected) throw new Error("An execution session accepted a task ID outside its project.");

    const autonomousStart = await tx.unsafe(
      "SELECT * FROM public.start_agent_execution_session($1::uuid, 'milestone', '{\"mode\":\"autonomous\",\"decision\":\"continue\",\"nextWave\":[]}'::jsonb, true)",
      [projectId],
    );
    if (autonomousStart[0]?.status !== "running" || autonomousStart[0]?.execution_mode !== "autonomous")
      throw new Error("Autonomous mode did not continue past a milestone checkpoint.");
    await tx.unsafe("SELECT public.cancel_agent_execution_session($1::uuid, true)", [autonomousStart[0].id]);

    // Session-scoped leases: current-wave enforcement, atomic audit, renewal,
    // expiration recovery, safe resumption and result submission to review.
    const leaseTaskA = randomUUID();
    const leaseTaskB = randomUUID();
    const leaseTaskCode = randomUUID();
    await tx.unsafe(
      "INSERT INTO public.agent_tasks (id, project_id, user_id, title, assigned_to, status, input) VALUES ($1, $2, $3, 'Session lease A', 'chatgpt', 'queued', '{}'::jsonb), ($4, $2, $3, 'Session lease B', 'chatgpt', 'queued', '{}'::jsonb), ($5, $2, $3, 'Session code task', 'chatgpt', 'queued', '{\"output_mode\":\"code\"}'::jsonb)",
      [leaseTaskA, projectId, userId, leaseTaskB, leaseTaskCode],
    );
    const leaseSession = await tx.unsafe(
      "SELECT * FROM public.start_agent_execution_session($1::uuid, 'routine', $2::jsonb, true)",
      [projectId, {
        mode: "autonomous",
        decision: "continue",
        nextWave: [
          { id: leaseTaskA, title: "Session lease A", status: "queued", assigned_to: "chatgpt", priority: 3 },
          { id: leaseTaskB, title: "Session lease B", status: "queued", assigned_to: "chatgpt", priority: 3 },
          { id: leaseTaskCode, title: "Session code task", status: "queued", assigned_to: "chatgpt", priority: 3 },
        ],
      }],
    );
    const leaseSessionId = leaseSession[0]?.id;
    if (leaseSession[0]?.status !== "running" || leaseSession[0]?.current_wave?.length !== 3)
      throw new Error("The running execution session did not persist its three-task wave.");

    const firstLease = await tx.unsafe(
      "SELECT * FROM public.claim_agent_execution_task($1::uuid, $2::uuid, 60)",
      [leaseSessionId, leaseTaskA],
    );
    if (firstLease.length !== 1 || firstLease[0]?.status !== "claimed"
        || firstLease[0]?.execution_session_id !== leaseSessionId
        || firstLease[0]?.lease_owner !== "chatgpt")
      throw new Error("A task was not atomically claimed and bound to its execution session.");

    const legacyWaveClaim = await tx.unsafe(
      "SELECT * FROM public.claim_agent_task($1::uuid, 60)",
      [leaseTaskB],
    );
    if (legacyWaveClaim.length !== 0)
      throw new Error("The legacy unscoped claim RPC bypassed the active execution wave.");

    const secondLease = await tx.unsafe(
      "SELECT * FROM public.claim_agent_execution_task($1::uuid, $2::uuid, 60)",
      [leaseSessionId, leaseTaskB],
    );
    if (secondLease.length !== 1 || secondLease[0]?.status !== "claimed")
      throw new Error("A second eligible current-wave task could not be claimed through its session.");

    await tx.unsafe(
      "UPDATE public.agent_tasks SET lease_expires_at = now() - interval '1 second' WHERE id = $1",
      [leaseTaskA],
    );
    let expiredLeaseRenewRejected = false;
    try {
      await tx.savepoint(async (sp) => sp.unsafe(
        "SELECT * FROM public.renew_agent_execution_task_lease($1::uuid, $2::uuid, 60)",
        [leaseSessionId, leaseTaskA],
      ));
    } catch (error) {
      expiredLeaseRenewRejected = error instanceof Error
        && error.message.includes("EXECUTION_SESSION_TASK_LEASE_NOT_RENEWABLE");
      if (!expiredLeaseRenewRejected) throw error;
    }
    if (!expiredLeaseRenewRejected)
      throw new Error("An expired task lease was incorrectly renewed.");

    const recovered = await tx.unsafe(
      "SELECT * FROM public.recover_expired_agent_execution_tasks($1::uuid)",
      [leaseSessionId],
    );
    if (recovered.length !== 1 || recovered[0]?.id !== leaseTaskA || recovered[0]?.status !== "queued"
        || recovered[0]?.lease_owner !== null || recovered[0]?.lease_expires_at !== null)
      throw new Error("An expired session lease was not safely returned to the queued state.");

    const reclaimed = await tx.unsafe(
      "SELECT * FROM public.claim_agent_execution_task($1::uuid, $2::uuid, 120)",
      [leaseSessionId, leaseTaskA],
    );
    if (reclaimed.length !== 1 || reclaimed[0]?.status !== "claimed")
      throw new Error("A recovered session task could not be claimed again.");

    const renewed = await tx.unsafe(
      "SELECT * FROM public.renew_agent_execution_task_lease($1::uuid, $2::uuid, 180)",
      [leaseSessionId, leaseTaskA],
    );
    if (renewed.length !== 1
        || new Date(renewed[0].lease_expires_at).getTime() <= new Date(reclaimed[0].lease_expires_at).getTime())
      throw new Error("A valid active session task lease did not extend.");

    await tx.unsafe(
      "INSERT INTO public.agent_project_files (project_id, task_id, user_id, path, content, version) VALUES ($1, $2, $3, 'src/session-read.lua', $4, 1)",
      [projectId, leaseTaskA, userId, "local api_key = 'do-not-expose'\nreturn true"]
    );
    const readableFile = await tx.unsafe(
      "SELECT * FROM public.read_agent_execution_task_project_file($1::uuid, $2::uuid, $3::text)",
      [leaseSessionId, leaseTaskA, "src/session-read.lua"],
    );
    if (readableFile.length !== 1 || readableFile[0]?.path !== "src/session-read.lua"
        || readableFile[0]?.version !== 1 || !readableFile[0]?.content.includes("do-not-expose")) {
      throw new Error("A task with a valid current-wave lease could not read its current project source revision.");
    }

    await tx.unsafe(
      "UPDATE public.agent_tasks SET lease_expires_at = now() - interval '1 second' WHERE id = $1",
      [leaseTaskA],
    );
    let expiredFileReadRejected = false;
    try {
      await tx.savepoint(async (sp) => sp.unsafe(
        "SELECT * FROM public.read_agent_execution_task_project_file($1::uuid, $2::uuid, $3::text)",
        [leaseSessionId, leaseTaskA, "src/session-read.lua"],
      ));
    } catch (error) {
      expiredFileReadRejected = error instanceof Error
        && error.message.includes("EXECUTION_TASK_FILE_NOT_FOUND_OR_LEASE_INVALID");
      if (!expiredFileReadRejected) throw error;
    }
    if (!expiredFileReadRejected)
      throw new Error("An expired task lease was allowed to read project source.");

    await tx.unsafe(
      "UPDATE public.agent_tasks SET lease_expires_at = now() + interval '180 seconds' WHERE id = $1",
      [leaseTaskA],
    );
    let credentialPathRejected = false;
    try {
      await tx.savepoint(async (sp) => sp.unsafe(
        "SELECT * FROM public.read_agent_execution_task_project_file($1::uuid, $2::uuid, $3::text)",
        [leaseSessionId, leaseTaskA, ".env.local"],
      ));
    } catch (error) {
      credentialPathRejected = error instanceof Error
        && error.message.includes("EXECUTION_TASK_FILE_PATH_NOT_ALLOWED");
      if (!credentialPathRejected) throw error;
    }
    if (!credentialPathRejected)
      throw new Error("The project-file read RPC accepted a credential-file path.");

    let codeOutputOnTextTaskRejected = false;
    try {
      await tx.savepoint(async (sp) => sp.unsafe(
        "SELECT * FROM public.submit_agent_execution_task_result($1::uuid, $2::uuid, 'Wrong output mode.', $3::jsonb)",
        [leaseSessionId, leaseTaskA, {
          mode: "code",
          files: [{ path: "src/not-a-code-task.ts", content: "export const mismatch = true;" }],
        }],
      ));
    } catch (error) {
      codeOutputOnTextTaskRejected = error instanceof Error
        && error.message.includes("EXECUTION_SESSION_CODE_RESULT_REQUIRES_CODE_TASK");
      if (!codeOutputOnTextTaskRejected) throw error;
    }
    if (!codeOutputOnTextTaskRejected)
      throw new Error("A text task accepted a code-file result payload.");

    let oversizedResultRejected = false;
    try {
      await tx.savepoint(async (sp) => sp.unsafe(
        "SELECT * FROM public.submit_agent_execution_task_result($1::uuid, $2::uuid, 'Oversized result.', $3::jsonb)",
        [leaseSessionId, leaseTaskA, { content: "x".repeat(3 * 1024 * 1024 + 128) }],
      ));
    } catch (error) {
      oversizedResultRejected = error instanceof Error
        && error.message.includes("EXECUTION_SESSION_TASK_RESULT_TOO_LARGE");
      if (!oversizedResultRejected) throw error;
    }
    if (!oversizedResultRejected)
      throw new Error("The session result endpoint accepted a payload larger than its storage bound.");

    const submitted = await tx.unsafe(
      "SELECT * FROM public.submit_agent_execution_task_result($1::uuid, $2::uuid, 'Session task result ready for review.', $3::jsonb)",
      [leaseSessionId, leaseTaskA, { deliverable: "review-packet" }],
    );
    if (submitted.length !== 1 || submitted[0]?.status !== "review"
        || submitted[0]?.lease_owner !== null
        || submitted[0]?.output?.deliverable !== "review-packet"
        || submitted[0]?.output?.summary !== "Session task result ready for review.")
      throw new Error("Session task result was not submitted atomically to review.");

    let outsideWaveRejected = false;
    try {
      await tx.savepoint(async (sp) => sp.unsafe(
        "SELECT * FROM public.claim_agent_execution_task($1::uuid, $2::uuid, 60)",
        [leaseSessionId, randomUUID()],
      ));
    } catch (error) {
      outsideWaveRejected = error instanceof Error
        && error.message.includes("EXECUTION_SESSION_TASK_OUTSIDE_CURRENT_WAVE");
      if (!outsideWaveRejected) throw error;
    }
    if (!outsideWaveRejected)
      throw new Error("A session claimed a task outside its persisted current wave.");

    await tx.unsafe("SELECT set_config('request.jwt.claim.sub', $1, true)", [otherUserId]);
    let foreignLeaseRejected = false;
    try {
      await tx.savepoint(async (sp) => sp.unsafe(
        "SELECT * FROM public.claim_agent_execution_task($1::uuid, $2::uuid, 60)",
        [leaseSessionId, leaseTaskB],
      ));
    } catch (error) {
      foreignLeaseRejected = error instanceof Error && error.message.includes("EXECUTION_SESSION_NOT_RUNNING");
      if (!foreignLeaseRejected) throw error;
    }
    if (!foreignLeaseRejected)
      throw new Error("Another user could claim a task from this execution session.");
    let foreignFileReadRejected = false;
    try {
      await tx.savepoint(async (sp) => sp.unsafe(
        "SELECT * FROM public.read_agent_execution_task_project_file($1::uuid, $2::uuid, $3::text)",
        [leaseSessionId, leaseTaskA, "src/session-read.lua"],
      ));
    } catch (error) {
      foreignFileReadRejected = error instanceof Error
        && error.message.includes("EXECUTION_TASK_FILE_NOT_FOUND_OR_LEASE_INVALID");
      if (!foreignFileReadRejected) throw error;
    }
    if (!foreignFileReadRejected)
      throw new Error("Another user could read a source file from this execution session.");
    await tx.unsafe("SELECT set_config('request.jwt.claim.sub', $1, true)", [userId]);

    // A code task claimed through a persisted session must use the same owner-reviewed
    // proposal pipeline as legacy code tasks; submission alone must not write source files.
    const codeLease = await tx.unsafe(
      "SELECT * FROM public.claim_agent_execution_task($1::uuid, $2::uuid, 180)",
      [leaseSessionId, leaseTaskCode],
    );
    if (codeLease.length !== 1 || codeLease[0]?.status !== "claimed"
        || codeLease[0]?.execution_session_id !== leaseSessionId)
      throw new Error("A code task could not be claimed inside its persisted execution session.");

    let missingCodeFilesRejected = false;
    try {
      await tx.savepoint(async (sp) => sp.unsafe(
        "SELECT * FROM public.submit_agent_execution_task_result($1::uuid, $2::uuid, 'Missing code files.', $3::jsonb)",
        [leaseSessionId, leaseTaskCode, { mode: "code" }],
      ));
    } catch (error) {
      missingCodeFilesRejected = error instanceof Error
        && error.message.includes("EXECUTION_SESSION_INVALID_CODE_TASK_RESULT");
      if (!missingCodeFilesRejected) throw error;
    }
    if (!missingCodeFilesRejected)
      throw new Error("A code task entered review without a bounded file proposal.");

    let unsafeCodePathRejected = false;
    try {
      await tx.savepoint(async (sp) => sp.unsafe(
        "SELECT * FROM public.submit_agent_execution_task_result($1::uuid, $2::uuid, 'Unsafe code path.', $3::jsonb)",
        [leaseSessionId, leaseTaskCode, {
          mode: "code",
          files: [{ path: "../unsafe.ts", content: "export const unsafe = true;" }],
        }],
      ));
    } catch (error) {
      unsafeCodePathRejected = error instanceof Error
        && error.message.includes("EXECUTION_SESSION_INVALID_CODE_TASK_RESULT");
      if (!unsafeCodePathRejected) throw error;
    }
    if (!unsafeCodePathRejected)
      throw new Error("A code task accepted a path-traversal proposal.");

    const codeProposalOutput = {
      mode: "code",
      files: [{
        path: "src/session-proposal.ts",
        content: "export const sessionScopedProposal = true;",
      }],
    };
    const codeSubmission = await tx.unsafe(
      "SELECT * FROM public.submit_agent_execution_task_result($1::uuid, $2::uuid, 'Session code proposal ready for owner review.', $3::jsonb)",
      [leaseSessionId, leaseTaskCode, codeProposalOutput],
    );
    if (codeSubmission.length !== 1 || codeSubmission[0]?.status !== "review"
        || codeSubmission[0]?.output?.mode !== "code"
        || codeSubmission[0]?.output?.files?.length !== 1
        || codeSubmission[0]?.lease_owner !== null)
      throw new Error("The session code proposal was not submitted as an owner-review item.");

    const prematureFiles = await tx.unsafe(
      "SELECT id FROM public.agent_project_files WHERE project_id = $1 AND path = 'src/session-proposal.ts'",
      [projectId],
    );
    if (prematureFiles.length !== 0)
      throw new Error("Submitting a session code proposal wrote source files before owner approval.");

    const codeAcceptance = await tx.unsafe(
      "SELECT public.accept_agent_code_task($1::uuid) AS result",
      [leaseTaskCode],
    );
    const acceptedCode = codeAcceptance[0]?.result;
    if (acceptedCode?.status !== "completed"
        || acceptedCode?.files?.[0]?.path !== "src/session-proposal.ts"
        || acceptedCode?.files?.[0]?.version !== 1)
      throw new Error("The owner could not accept a session-submitted code proposal as a versioned project file.");

    const acceptedSessionFile = await tx.unsafe(
      "SELECT path, content, version, is_current FROM public.agent_project_files WHERE project_id = $1 AND task_id = $2",
      [projectId, leaseTaskCode],
    );
    if (acceptedSessionFile.length !== 1
        || acceptedSessionFile[0]?.path !== "src/session-proposal.ts"
        || acceptedSessionFile[0]?.version !== 1
        || acceptedSessionFile[0]?.is_current !== true
        || acceptedSessionFile[0]?.content !== "export const sessionScopedProposal = true;")
      throw new Error("The accepted session code proposal was not stored as the expected current source revision.");

    const sessionAfterCodeAcceptance = await tx.unsafe(
      "SELECT status, current_wave FROM public.agent_execution_sessions WHERE id = $1",
      [leaseSessionId],
    );
    if (sessionAfterCodeAcceptance[0]?.status !== "running"
        || sessionAfterCodeAcceptance[0]?.current_wave?.length !== 3)
      throw new Error("Owner acceptance of one session code task incorrectly bypassed remaining current-wave work.");

    const leaseTaskEvents = await tx.unsafe(
      "SELECT event_type, payload->>'action' AS action FROM public.agent_task_events WHERE task_id = $1 ORDER BY created_at",
      [leaseTaskA],
    );
    const eventKinds = leaseTaskEvents.map((event) => event.event_type);
    if (leaseTaskEvents.length !== 5
        || eventKinds.join(",") !== "claimed,status_changed,claimed,note,result_submitted"
        || leaseTaskEvents[3]?.action !== "lease_renewed")
      throw new Error("Session lease claims, renewal, recovery and result submission were not audited atomically.");

    const cancelledLeaseSession = await tx.unsafe(
      "SELECT * FROM public.cancel_agent_execution_session($1::uuid, true)",
      [leaseSessionId],
    );
    if (cancelledLeaseSession[0]?.status !== "cancelled")
      throw new Error("The session with completed review submission did not cancel cleanly.");
    const taskAfterCancellation = await tx.unsafe(
      "SELECT status, lease_owner, lease_expires_at FROM public.agent_tasks WHERE id = $1",
      [leaseTaskB],
    );
    if (taskAfterCancellation[0]?.status !== "queued"
        || taskAfterCancellation[0]?.lease_owner !== null
        || taskAfterCancellation[0]?.lease_expires_at !== null)
      throw new Error("Cancelling an execution session did not release its outstanding task lease.");

    // Repeatedly expired leases use the same three-claim budget and then block.
    const expiryRetryTaskId = randomUUID();
    const failureRetryTaskId = randomUUID();
    await tx.unsafe(
      "INSERT INTO public.agent_tasks (id, project_id, user_id, title, assigned_to, status) VALUES ($1, $2, $3, 'Expiry retry task', 'chatgpt', 'queued'), ($4, $2, $3, 'Explicit failure retry task', 'chatgpt', 'queued')",
      [expiryRetryTaskId, projectId, userId, failureRetryTaskId],
    );
    const expiryRetrySession = await tx.unsafe(
      "SELECT * FROM public.start_agent_execution_session($1::uuid, 'routine', $2::jsonb, true)",
      [projectId, {
        mode: "autonomous",
        decision: "continue",
        nextWave: [
          { id: expiryRetryTaskId, title: "Expiry retry task", status: "queued", assigned_to: "chatgpt", priority: 3 },
          { id: failureRetryTaskId, title: "Explicit failure retry task", status: "queued", assigned_to: "chatgpt", priority: 3 },
        ],
      }],
    );
    const expiryRetrySessionId = expiryRetrySession[0]?.id;

    // Explicitly reported failures and expired leases use the same three-claim budget.
    for (let attempt = 1; attempt <= 3; attempt++) {
      const retryClaim = await tx.unsafe(
        "SELECT * FROM public.claim_agent_execution_task($1::uuid, $2::uuid, 60)",
        [expiryRetrySessionId, failureRetryTaskId],
      );
      if (retryClaim.length !== 1 || retryClaim[0]?.status !== "claimed")
        throw new Error(`Session failure retry ${attempt} could not claim its task.`);
      const failureResult = await tx.unsafe(
        "SELECT * FROM public.fail_agent_execution_task_attempt($1::uuid, $2::uuid, $3::text)",
        [expiryRetrySessionId, failureRetryTaskId, attempt === 1 ? "tool_unavailable" : "verification_failed"],
      );
      const expectedStatus = attempt < 3 ? "queued" : "blocked";
      if (failureResult.length !== 1 || failureResult[0]?.status !== expectedStatus
          || failureResult[0]?.lease_owner !== null || failureResult[0]?.lease_expires_at !== null)
        throw new Error(`Session task failure attempt ${attempt} did not follow the bounded retry policy.`);
    }
    const exhaustedTaskState = await tx.unsafe(
      "SELECT status FROM public.agent_tasks WHERE id = $1",
      [failureRetryTaskId],
    );
    if (exhaustedTaskState[0]?.status !== "blocked")
      throw new Error("A task did not remain blocked after its three-attempt session retry budget was exhausted.");
    let exhaustedExplicitClaimRejected = false;
    try {
      await tx.savepoint(async (sp) => sp.unsafe(
        "SELECT * FROM public.claim_agent_execution_task($1::uuid, $2::uuid, 60)",
        [expiryRetrySessionId, failureRetryTaskId],
      ));
    } catch (error) {
      exhaustedExplicitClaimRejected = error instanceof Error
        && error.message.includes("EXECUTION_SESSION_TASK_NOT_CLAIMABLE_OR_RETRY_LIMIT_REACHED");
      if (!exhaustedExplicitClaimRejected) throw error;
    }
    if (!exhaustedExplicitClaimRejected)
      throw new Error("A task remained claimable after its three-attempt session retry budget was exhausted.");

    for (let attempt = 1; attempt <= 3; attempt++) {
      const claimed = await tx.unsafe(
        "SELECT * FROM public.claim_next_agent_execution_task($1::uuid, 60)",
        [expiryRetrySessionId],
      );
      if (claimed.length !== 1 || claimed[0]?.id !== expiryRetryTaskId || claimed[0]?.status !== "claimed")
        throw new Error(`Expired lease attempt ${attempt} could not claim its eligible task.`);
      await tx.unsafe(
        "UPDATE public.agent_tasks SET lease_expires_at = clock_timestamp() - interval '1 second' WHERE id = $1",
        [expiryRetryTaskId],
      );
      const recoveredAttempt = await tx.unsafe(
        "SELECT * FROM public.recover_expired_agent_execution_tasks($1::uuid)",
        [expiryRetrySessionId],
      );
      const expectedStatus = attempt < 3 ? "queued" : "blocked";
      if (recoveredAttempt.length !== 1 || recoveredAttempt[0]?.status !== expectedStatus)
        throw new Error(`Expired lease attempt ${attempt} did not obey the bounded retry policy.`);
    }
    const expiredTaskClaimAfterLimit = await tx.unsafe(
      "SELECT * FROM public.claim_next_agent_execution_task($1::uuid, 60)",
      [expiryRetrySessionId],
    );
    if (expiredTaskClaimAfterLimit.length !== 0)
      throw new Error("A task with three expired leases was claimable again.");
    await tx.unsafe(
      "SELECT * FROM public.cancel_agent_execution_session($1::uuid, true)",
      [expiryRetrySessionId],
    );

    // A fixed project plan advances through dependency waves after owner review.
    await tx.unsafe(
      "UPDATE public.agent_projects SET metadata = jsonb_set(metadata, '{execution_mode}', '\"test_checkpoints\"'::jsonb, true) WHERE id = $1",
      [projectId],
    );
    const waveTaskA = randomUUID();
    const waveTaskB = randomUUID();
    await tx.unsafe(
      "INSERT INTO public.agent_tasks (id, project_id, user_id, title, assigned_to, status) VALUES ($1, $2, $3, 'Wave A task', 'chatgpt', 'queued'), ($4, $2, $3, 'Wave B task', 'chatgpt', 'blocked')",
      [waveTaskA, projectId, userId, waveTaskB],
    );
    await tx.unsafe(
      "INSERT INTO public.agent_task_dependencies (project_id, user_id, task_id, depends_on_task_id) VALUES ($1, $2, $3, $4)",
      [projectId, userId, waveTaskB, waveTaskA],
    );
    const progressionStart = await tx.unsafe(
      "SELECT * FROM public.start_agent_execution_session($1::uuid, 'routine', $2::jsonb, true)",
      [projectId, {
        mode: "test_checkpoints",
        decision: "continue",
        nextWave: [{ id: waveTaskA, title: "Wave A task", status: "queued", assigned_to: "chatgpt", priority: 3 }],
        plannedTaskIds: [waveTaskA, waveTaskB],
      }],
    );
    const progressionSessionId = progressionStart[0]?.id;
    if (progressionStart[0]?.status !== "running"
        || progressionStart[0]?.current_wave?.[0] !== waveTaskA
        || progressionStart[0]?.planned_task_ids?.length !== 2)
      throw new Error("The new session did not persist its full approved task plan.");

    await tx.unsafe("UPDATE public.agent_tasks SET status = 'review' WHERE id = $1", [waveTaskA]);
    const stillWaiting = await tx.unsafe(
      "SELECT status, current_wave FROM public.agent_execution_sessions WHERE id = $1",
      [progressionSessionId],
    );
    if (stillWaiting[0]?.status !== "running" || stillWaiting[0]?.current_wave?.[0] !== waveTaskA)
      throw new Error("A task awaiting owner review incorrectly advanced its execution wave.");

    await tx.unsafe("UPDATE public.agent_tasks SET status = 'completed' WHERE id = $1", [waveTaskA]);
    const waitingOnBlockedTask = await tx.unsafe(
      "SELECT status, current_wave FROM public.agent_execution_sessions WHERE id = $1",
      [progressionSessionId],
    );
    if (waitingOnBlockedTask[0]?.status !== "running"
        || waitingOnBlockedTask[0]?.current_wave?.[0] !== waveTaskA)
      throw new Error("The session did not remain open while its next planned task was blocked.");

    await tx.unsafe("UPDATE public.agent_tasks SET status = 'queued' WHERE id = $1", [waveTaskB]);
    const nextWavePause = await tx.unsafe(
      "SELECT status, checkpoint, current_wave FROM public.agent_execution_sessions WHERE id = $1",
      [progressionSessionId],
    );
    if (nextWavePause[0]?.status !== "paused_testing"
        || nextWavePause[0]?.checkpoint !== "milestone"
        || nextWavePause[0]?.current_wave?.[0] !== waveTaskB)
      throw new Error("Re-queuing an unblocked planned task did not advance to it and pause for testing.");

    const progressionResume = await tx.unsafe(
      "SELECT * FROM public.resume_agent_execution_session($1::uuid, true, true, 'First wave passed its owner test checkpoint.')",
      [progressionSessionId],
    );
    if (progressionResume[0]?.status !== "running"
        || progressionResume[0]?.current_wave?.[0] !== waveTaskB)
      throw new Error("Resuming a testing checkpoint did not preserve the next ready wave.");

    await tx.unsafe("UPDATE public.agent_tasks SET status = 'completed' WHERE id = $1", [waveTaskB]);
    const progressionComplete = await tx.unsafe(
      "SELECT status, current_wave, finished_at FROM public.agent_execution_sessions WHERE id = $1",
      [progressionSessionId],
    );
    if (progressionComplete[0]?.status !== "completed"
        || progressionComplete[0]?.current_wave?.length !== 0
        || progressionComplete[0]?.finished_at == null)
      throw new Error("Completing the final planned task did not finish the execution session.");

    // ChatGPT can atomically pick the highest-priority ready task without a task ID.
    await tx.unsafe(
      "UPDATE public.agent_projects SET metadata = jsonb_set(metadata, '{execution_mode}', '\"autonomous\"'::jsonb, true) WHERE id = $1",
      [projectId],
    );
    const nextTaskHigh = randomUUID();
    const nextTaskLow = randomUUID();
    const nextTaskOtherAssignee = randomUUID();
    const nextTaskFutureChatGPT = randomUUID();
    const nextTaskFutureLumquo = randomUUID();
    await tx.unsafe(
      "INSERT INTO public.agent_tasks (id, project_id, user_id, title, assigned_to, status, priority) VALUES ($1, $2, $3, 'Next task high', 'chatgpt', 'queued', 5), ($4, $2, $3, 'Next task low', 'chatgpt', 'queued', 2), ($5, $2, $3, 'Lumquo-only current task', 'lumquo', 'queued', 4), ($6, $2, $3, 'Future ChatGPT task', 'chatgpt', 'queued', 3), ($7, $2, $3, 'Future Lumquo task', 'lumquo', 'queued', 3)",
      [nextTaskHigh, projectId, userId, nextTaskLow, nextTaskOtherAssignee, nextTaskFutureChatGPT, nextTaskFutureLumquo],
    );
    const nextTaskStart = await tx.unsafe(
      "SELECT * FROM public.start_agent_execution_session($1::uuid, 'routine', $2::jsonb, true)",
      [projectId, {
        mode: "autonomous",
        decision: "continue",
        nextWave: [
          { id: nextTaskHigh, title: "Next task high", status: "queued", assigned_to: "chatgpt", priority: 5 },
          { id: nextTaskLow, title: "Next task low", status: "queued", assigned_to: "chatgpt", priority: 2 },
          { id: nextTaskOtherAssignee, title: "Lumquo-only task", status: "queued", assigned_to: "lumquo", priority: 4 },
        ],
        plannedTaskIds: [nextTaskHigh, nextTaskLow, nextTaskOtherAssignee, nextTaskFutureChatGPT, nextTaskFutureLumquo],
      }],
    );
    const nextTaskSessionId = nextTaskStart[0]?.id;
    if (nextTaskStart[0]?.status !== "running" || nextTaskStart[0]?.current_wave?.length !== 3)
      throw new Error("The task-picker execution session did not persist its complete current wave.");
    const legacyFutureChatGPTClaim = await tx.unsafe(
      "SELECT * FROM public.claim_agent_task($1::uuid, 90)",
      [nextTaskFutureChatGPT],
    );
    const legacyFutureLumquoClaim = await tx.unsafe(
      "SELECT * FROM public.claim_lumquo_agent_task($1::uuid, 90)",
      [nextTaskFutureLumquo],
    );
    if (legacyFutureChatGPTClaim.length !== 0 || legacyFutureLumquoClaim.length !== 0)
      throw new Error("Legacy unscoped claim tools bypassed the approved session's future task plan.");

    const firstAutomaticClaim = await tx.unsafe(
      "SELECT * FROM public.claim_next_agent_execution_task($1::uuid, 90)",
      [nextTaskSessionId],
    );
    if (firstAutomaticClaim.length !== 1 || firstAutomaticClaim[0]?.id !== nextTaskHigh
        || firstAutomaticClaim[0]?.lease_owner !== "chatgpt"
        || firstAutomaticClaim[0]?.execution_session_id !== nextTaskSessionId)
      throw new Error("The task picker did not claim the highest-priority eligible ChatGPT task.");
    const sessionAfterClaim = await tx.unsafe(
      "SELECT status, current_wave FROM public.agent_execution_sessions WHERE id = $1",
      [nextTaskSessionId],
    );
    if (sessionAfterClaim[0]?.status !== "running" || sessionAfterClaim[0]?.current_wave?.length !== 3)
      throw new Error("Claiming work changed the session checkpoint or current wave.");

    const secondAutomaticClaim = await tx.unsafe(
      "SELECT * FROM public.claim_next_agent_execution_task($1::uuid, 90)",
      [nextTaskSessionId],
    );
    if (secondAutomaticClaim.length !== 1 || secondAutomaticClaim[0]?.id !== nextTaskLow)
      throw new Error("The task picker did not return the next eligible ChatGPT task.");

    const noMoreAutomaticClaims = await tx.unsafe(
      "SELECT * FROM public.claim_next_agent_execution_task($1::uuid, 90)",
      [nextTaskSessionId],
    );
    if (noMoreAutomaticClaims.length !== 0)
      throw new Error("The task picker claimed a task assigned to another executor or returned duplicate work.");

    const pickerEvents = await tx.unsafe(
      "SELECT count(*)::integer AS count FROM public.agent_task_events WHERE task_id = ANY($1::uuid[]) AND event_type = 'claimed'",
      [[nextTaskHigh, nextTaskLow]],
    );
    if (pickerEvents[0]?.count !== 2)
      throw new Error("Automatic task claims were not individually audited.");

    const cancelledPickerSession = await tx.unsafe(
      "SELECT * FROM public.cancel_agent_execution_session($1::uuid, true)",
      [nextTaskSessionId],
    );
    if (cancelledPickerSession[0]?.status !== "cancelled")
      throw new Error("The automatic task-picker session could not be cancelled.");
    const pickerLeaseCleanup = await tx.unsafe(
      "SELECT count(*)::integer AS count FROM public.agent_tasks WHERE id = ANY($1::uuid[]) AND status <> 'queued'",
      [[nextTaskHigh, nextTaskLow]],
    );
    if (pickerLeaseCleanup[0]?.count !== 0)
      throw new Error("Cancelling the task-picker session did not release its outstanding claims.");

    // Owner rework does not consume a claim attempt or advance the dependency wave.
    // Only a second accepted result completes the prerequisite and advances to task B.
    const reviewReworkTaskA = randomUUID();
    const reviewReworkTaskB = randomUUID();
    await tx.unsafe(
      "INSERT INTO public.agent_tasks (id, project_id, user_id, title, assigned_to, status) VALUES ($1, $2, $3, 'Review lifecycle A', 'chatgpt', 'queued'), ($4, $2, $3, 'Review lifecycle B', 'chatgpt', 'queued')",
      [reviewReworkTaskA, projectId, userId, reviewReworkTaskB],
    );
    await tx.unsafe(
      "INSERT INTO public.agent_task_dependencies (project_id, user_id, task_id, depends_on_task_id) VALUES ($1, $2, $3, $4)",
      [projectId, userId, reviewReworkTaskB, reviewReworkTaskA],
    );
    const reviewLifecycleStart = await tx.unsafe(
      "SELECT * FROM public.start_agent_execution_session($1::uuid, 'routine', $2::jsonb, true)",
      [projectId, {
        mode: "autonomous",
        decision: "continue",
        nextWave: [{ id: reviewReworkTaskA, title: "Review lifecycle A", status: "queued", assigned_to: "chatgpt", priority: 3 }],
        plannedTaskIds: [reviewReworkTaskA, reviewReworkTaskB],
      }],
    );
    const reviewLifecycleSessionId = reviewLifecycleStart[0]?.id;
    if (reviewLifecycleStart[0]?.status !== "running"
        || reviewLifecycleStart[0]?.current_wave?.[0] !== reviewReworkTaskA
        || reviewLifecycleStart[0]?.planned_task_ids?.length !== 2)
      throw new Error("The owner-review lifecycle session did not persist its full dependency plan.");

    const reviewFirstClaim = await tx.unsafe(
      "SELECT * FROM public.claim_agent_execution_task($1::uuid, $2::uuid, 90)",
      [reviewLifecycleSessionId, reviewReworkTaskA],
    );
    if (reviewFirstClaim.length !== 1 || reviewFirstClaim[0]?.status !== "claimed")
      throw new Error("The owner-review lifecycle task could not be claimed.");
    const firstReviewSubmission = await tx.unsafe(
      "SELECT * FROM public.submit_agent_execution_task_result($1::uuid, $2::uuid, 'First attempt for owner review.', $3::jsonb)",
      [reviewLifecycleSessionId, reviewReworkTaskA, { deliverable: "first-attempt" }],
    );
    if (firstReviewSubmission[0]?.status !== "review")
      throw new Error("The first execution result did not wait for owner review.");

    const reworkedTask = await tx.unsafe(
      "UPDATE public.agent_tasks SET status = 'queued', lease_owner = NULL, lease_expires_at = NULL, updated_at = clock_timestamp() WHERE id = $1 AND status = 'review' RETURNING status",
      [reviewReworkTaskA],
    );
    if (reworkedTask[0]?.status !== "queued")
      throw new Error("Owner rework did not requeue the reviewed task.");
    await tx.unsafe(
      "INSERT INTO public.agent_task_events (project_id, task_id, user_id, actor, event_type, payload) VALUES ($1, $2, $3, 'human', 'reviewed', '{\"decision\":\"rework\"}'::jsonb)",
      [projectId, reviewReworkTaskA, userId],
    );
    const afterRework = await tx.unsafe(
      "SELECT session.status AS session_status, session.current_wave, task.status AS task_status, prerequisite.status AS prerequisite_status FROM public.agent_execution_sessions AS session JOIN public.agent_tasks AS task ON task.id = $2 JOIN public.agent_tasks AS prerequisite ON prerequisite.id = $3 WHERE session.id = $1",
      [reviewLifecycleSessionId, reviewReworkTaskA, reviewReworkTaskB],
    );
    const attemptsAfterRework = await tx.unsafe(
      "SELECT count(*)::integer AS count FROM public.agent_task_events WHERE task_id = $1 AND actor = 'chatgpt' AND event_type = 'claimed'",
      [reviewReworkTaskA],
    );
    if (afterRework[0]?.session_status !== "running"
        || afterRework[0]?.current_wave?.[0] !== reviewReworkTaskA
        || afterRework[0]?.task_status !== "queued"
        || afterRework[0]?.prerequisite_status !== "queued"
        || attemptsAfterRework[0]?.count !== 1)
      throw new Error("Owner rework advanced the wave or consumed a claim attempt.");

    const reviewSecondClaim = await tx.unsafe(
      "SELECT * FROM public.claim_agent_execution_task($1::uuid, $2::uuid, 90)",
      [reviewLifecycleSessionId, reviewReworkTaskA],
    );
    if (reviewSecondClaim.length !== 1 || reviewSecondClaim[0]?.status !== "claimed")
      throw new Error("The reworked task could not be claimed for its next attempt.");
    const secondReviewSubmission = await tx.unsafe(
      "SELECT * FROM public.submit_agent_execution_task_result($1::uuid, $2::uuid, 'Reworked result ready for owner review.', $3::jsonb)",
      [reviewLifecycleSessionId, reviewReworkTaskA, { deliverable: "reworked-result" }],
    );
    if (secondReviewSubmission[0]?.status !== "review")
      throw new Error("The reworked result skipped owner review.");

    await tx.unsafe(
      "UPDATE public.agent_tasks SET status = 'completed', lease_owner = NULL, lease_expires_at = NULL, updated_at = clock_timestamp() WHERE id = $1 AND status = 'review'",
      [reviewReworkTaskA],
    );
    await tx.unsafe(
      "INSERT INTO public.agent_task_events (project_id, task_id, user_id, actor, event_type, payload) VALUES ($1, $2, $3, 'human', 'reviewed', '{\"decision\":\"accept\"}'::jsonb)",
      [projectId, reviewReworkTaskA, userId],
    );
    const afterAcceptance = await tx.unsafe(
      "SELECT session.status AS session_status, session.current_wave, completed.status AS completed_status, next_task.status AS next_task_status FROM public.agent_execution_sessions AS session JOIN public.agent_tasks AS completed ON completed.id = $2 JOIN public.agent_tasks AS next_task ON next_task.id = $3 WHERE session.id = $1",
      [reviewLifecycleSessionId, reviewReworkTaskA, reviewReworkTaskB],
    );
    const attemptsAfterAcceptance = await tx.unsafe(
      "SELECT count(*)::integer AS count FROM public.agent_task_events WHERE task_id = $1 AND actor = 'chatgpt' AND event_type = 'claimed'",
      [reviewReworkTaskA],
    );
    if (afterAcceptance[0]?.session_status !== "running"
        || afterAcceptance[0]?.current_wave?.[0] !== reviewReworkTaskB
        || afterAcceptance[0]?.completed_status !== "completed"
        || afterAcceptance[0]?.next_task_status !== "queued"
        || attemptsAfterAcceptance[0]?.count !== 2)
      throw new Error("Only explicit owner acceptance should complete the prerequisite and advance to its dependent task.");

    const cancelledReviewLifecycle = await tx.unsafe(
      "SELECT * FROM public.cancel_agent_execution_session($1::uuid, true)",
      [reviewLifecycleSessionId],
    );
    if (cancelledReviewLifecycle[0]?.status !== "cancelled")
      throw new Error("The owner-review lifecycle test session could not be cancelled.");

    const history = await tx.unsafe(
      "SELECT event_type FROM public.agent_execution_session_events WHERE session_id = ANY($1::uuid[]) ORDER BY created_at",
      [[approvalStart[0].id, testingStart[0].id, autonomousStart[0].id, leaseSessionId, progressionSessionId, nextTaskSessionId, reviewLifecycleSessionId]],
    );
    if (history.map((event) => event.event_type).join(",") !==
        "paused_for_approval,resumed_after_approval,cancelled,paused_for_testing,resumed_after_testing,cancelled,started,cancelled,started,cancelled,started,paused_for_testing,resumed_after_testing,completed,started,cancelled,started,wave_advanced,cancelled")
      throw new Error("Execution session state changes were not written to the append-only audit trail.");

    const writePrivileges = await tx.unsafe(
      "SELECT has_table_privilege('authenticated','public.agent_execution_sessions','INSERT') AS can_insert_sessions, has_table_privilege('authenticated','public.agent_execution_sessions','UPDATE') AS can_update_sessions, has_table_privilege('authenticated','public.agent_execution_session_events','UPDATE') AS can_rewrite_events, has_function_privilege('authenticated','public.start_agent_execution_session(uuid,text,jsonb,boolean)','EXECUTE') AS can_start_rpc, has_function_privilege('authenticated','public.resume_agent_execution_session(uuid,boolean,boolean,text)','EXECUTE') AS can_resume_rpc, has_function_privilege('authenticated','public.claim_next_agent_execution_task(uuid,integer)','EXECUTE') AS can_claim_next_rpc, has_function_privilege('authenticated','public.fail_agent_execution_task_attempt(uuid,uuid,text)','EXECUTE') AS can_fail_task_rpc, has_function_privilege('anon','public.fail_agent_execution_task_attempt(uuid,uuid,text)','EXECUTE') AS anon_can_fail_task_rpc",
    );
    if (writePrivileges[0]?.can_insert_sessions || writePrivileges[0]?.can_update_sessions
        || writePrivileges[0]?.can_rewrite_events || !writePrivileges[0]?.can_start_rpc
        || !writePrivileges[0]?.can_resume_rpc || !writePrivileges[0]?.can_claim_next_rpc
        || !writePrivileges[0]?.can_fail_task_rpc || writePrivileges[0]?.anon_can_fail_task_rpc)
      throw new Error("Execution session writes are not restricted to the explicit-confirmation RPCs.");

    await tx.unsafe("SELECT set_config('request.jwt.claim.sub', $1, true)", [otherUserId]);
    const foreignSessions = await tx.unsafe("SELECT count(*)::integer AS count FROM public.agent_execution_sessions");
    const foreignEvents = await tx.unsafe("SELECT count(*)::integer AS count FROM public.agent_execution_session_events");
    if (foreignSessions[0]?.count !== 0 || foreignEvents[0]?.count !== 0)
      throw new Error("Execution session RLS exposed another user's sessions or events.");
    return { sessions: 8, events: history.length };
  });
  if (sessionTests.sessions !== 8 || sessionTests.events !== 19)
    throw new Error("Execution session migration checks returned unexpected counts.");

  console.log("Shared workspace, project-history, file restore, archive guards, structured requirements/decisions, usage-budget and desktop bridge pairing and execution-session migrations passed: tenant isolation, project history, immutable decision supersession, requirement updates, dependency ordering, safe code paths, archived-project read-only triggers, blocked claims/reviews/restores, disabled budgets, reservations, release and settlement, server-only bridge credentials and append-only device audit, persistent session modes, explicit checkpoint acknowledgements, bounded three-attempt failure and lease-expiry retries, owner-intervention blocking, owner rework without retry consumption, owner-acceptance-only dependency progression, cancellation and tenant isolation.");
} finally {
  await sql.end();
}
