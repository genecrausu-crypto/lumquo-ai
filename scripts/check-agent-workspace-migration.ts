import { randomUUID } from "node:crypto";
import postgres from "postgres";

const databaseUrl = process.env["DATABASE_URL"];
if (!databaseUrl) throw new Error("DATABASE_URL is required for the migration test.");

const sql = postgres(databaseUrl, { max: 1 });
const migrationPath = "supabase/migrations/20261225130000_create_shared_agent_workspace.sql";
const budgetMigrationPath = "supabase/migrations/20261225140000_agent_usage_budget.sql";

try {
  await sql.unsafe("CREATE ROLE anon NOLOGIN");
  await sql.unsafe("CREATE ROLE authenticated NOLOGIN");
  await sql.unsafe("CREATE ROLE service_role NOLOGIN BYPASSRLS");
  await sql.unsafe("CREATE SCHEMA auth");
  await sql.unsafe("CREATE TABLE auth.users (id uuid PRIMARY KEY)");
  await sql.unsafe(
    "CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS 'SELECT nullif(current_setting(''request.jwt.claim.sub'', true), '''')::uuid'",
  );
  await sql.unsafe("GRANT USAGE ON SCHEMA auth TO authenticated");
  await sql.unsafe("CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $ SELECT current_setting('request.jwt.claim.role', true) $");
  await sql.unsafe("GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated");
  await sql.unsafe("GRANT USAGE ON SCHEMA auth TO service_role");
  await sql.unsafe("GRANT EXECUTE ON FUNCTION auth.role() TO service_role");

  await sql.file(migrationPath);
  await sql.file(budgetMigrationPath);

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

  await sql.begin(async (tx) => {
    await tx.unsafe("SET LOCAL ROLE authenticated");
    await tx`SELECT set_config('request.jwt.claim.sub', ${userId}, true)`;
    await tx`
      INSERT INTO public.agent_projects (id, user_id, title)
      VALUES (${projectId}, ${userId}, 'Migration test project')
    `;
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
      SELECT version, content, is_current
      FROM public.agent_project_files
      WHERE project_id = ${projectId} AND user_id = ${userId} AND path = 'src/main.ts'
      ORDER BY version
    `;
    if (versions.length !== 2 || versions[0].is_current !== false || versions[1].version !== 2
        || versions[1].content !== "export const ready = false;" || versions[1].is_current !== true)
      throw new Error("Project file versioning did not preserve the previous version and promote the new one.");
  });

  await sql.begin(async (tx) => {
    await tx.unsafe("SET LOCAL ROLE authenticated");
    await tx`SELECT set_config('request.jwt.claim.sub', ${otherUserId}, true)`;
    const visible = await tx`SELECT id FROM public.agent_projects`;
    if (visible.length !== 0)
      throw new Error("RLS exposed another user's project.");
    const visibleFiles = await tx`SELECT id FROM public.agent_project_files`;
    if (visibleFiles.length !== 0)
      throw new Error("RLS exposed another user's project files.");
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

  console.log("Shared workspace and usage-budget migrations applied; existing workspace isolation, lease, dependency and versioning integration checks passed.");
} finally {
  await sql.end();
}
