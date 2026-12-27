import { z } from "zod";

const finiteNumber = z.number().finite();
const vector = (minimum: number, maximum: number) => z.array(finiteNumber.min(minimum).max(maximum)).length(3);
const name = z.string().min(1).max(64).regex(/^[A-Za-z0-9 _.-]+$/);
const materialSchema = z.object({
  name: name.optional(),
  base_color: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
  metallic: finiteNumber.min(0).max(1).optional(),
  roughness: finiteNumber.min(0).max(1).optional(),
}).strict();
const objectSchema = z.object({
  name,
  primitive: z.enum(["CUBE", "UV_SPHERE", "ICO_SPHERE", "CYLINDER", "CONE", "PLANE"]),
  location: vector(-1000, 1000).optional(),
  rotation_degrees: vector(-3600, 3600).optional(),
  scale: vector(0.01, 100).optional(),
  material: materialSchema.nullable().optional(),
}).strict();
const scenePlanSchema = z.object({
  schema_version: z.literal(1),
  name: name.optional(),
  objects: z.array(objectSchema).min(1).max(100),
}).strict();

export type DesktopBridgeScenePlan = z.infer<typeof scenePlanSchema>;
export function validateDesktopBridgeScenePlan(value: unknown): DesktopBridgeScenePlan {
  const plan = scenePlanSchema.parse(value);
  const names = plan.objects.map((item) => item.name);
  if (new Set(names).size !== names.length) throw new Error("Scene object names must be unique.");
  return plan;
}
