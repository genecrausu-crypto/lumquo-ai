import { randomUUID } from "node:crypto";
import postgres from "postgres";

const databaseUrl = process.env["DATABASE_URL"];
if (!databaseUrl) throw new Error("DATABASE_URL is required for the migration test.");

const sql = postgres(databaseUrl, { max: 1 });
const migrationPath = "supabase/migrations/20261225130000_create_shared_agent_workspace.sql";

try {
  await sql.unsafe("CREATE ROLE anon NOLOGIN");
  await sql.unsafe("CREATE ROLE authenticated NOLOGIN");
  await sql.unsafe("CREATE ROLE service_role NOLOGIN");
  await sql.unsafe("CREATE SCHEMA auth");
  await sql.unsafe("CREATE TABLE auth.users (id uuid PRIMARY KEY)");
  await sql.unsafe(`
    CREATE FUNCTION auth.uid()
    RETURNS uuid
    LANGUAGE sql
    STABLE
    AS $
      SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $
  `);
  await sql.unsafe("GRANT USAGE ON SCHEMA auth TO authenticated");
  await sql.unsafe("GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated");

  await sql.file(migrationPath);

  const userId = randomUUID();
  const otherUserId = randomUUID();
  const projectId = randomUUID();
  const dependencyId = randomUUID();
  const taskId = randomUUID();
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
  });

  await sql.begin(async (tx) => {
    await tx.unsafe("SET LOCAL ROLE authenticated");
    await tx`SELECT set_config('request.jwt.claim.sub', ${otherUserId}, true)`;
    const visible = await tx`SELECT id FROM public.agent_projects`;
    if (visible.length !== 0)
      throw new Error("RLS exposed another user's project.");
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

  console.log("Shared workspace migration passed: schema, RLS isolation, dependency ordering, cycle prevention and atomic ChatGPT leases.");
} finally {
  await sql.end();
}
