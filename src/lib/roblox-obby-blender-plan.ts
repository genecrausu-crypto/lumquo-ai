export type RobloxPosition = readonly [number, number, number];

type BlenderSceneObject = {
  name: string;
  primitive: "CUBE";
  location: [number, number, number];
  rotation_degrees: [number, number, number];
  scale: [number, number, number];
  material: {
    name: string;
    base_color: string;
    metallic: number;
    roughness: number;
  };
};

export type BlenderScenePlan = {
  schema_version: 1;
  name: string;
  objects: BlenderSceneObject[];
};

const PLATFORM_SCALE: [number, number, number] = [9, 9, 1];
const STEP_SCALE: [number, number, number] = [6, 6, 1];

function toBlenderPosition(position: RobloxPosition): [number, number, number] {
  const [x, y, z] = position;
  if (![x, y, z].every((value) => Number.isFinite(value) && Math.abs(value) <= 1000)) {
    throw new Error("Roblox obby positions must be finite values within ±1000 studs.");
  }
  // Roblox uses Y-up; Blender uses Z-up. Preserve X and map Roblox Z to Blender Y.
  return [x, z, y];
}

/**
 * Creates a Blender add-on v1 scene plan matching the starter Roblox obby layout.
 * Coordinates are converted from Roblox Y-up to Blender Z-up; pad dimensions
 * mirror the generated Roblox parts. This is a manual JSON handoff, not a live bridge.
 */
export function createRobloxObbyBlenderScenePlan(input: {
  checkpoints: readonly RobloxPosition[];
  finishPosition: RobloxPosition;
}): BlenderScenePlan {
  if (input.checkpoints.length < 2 || input.checkpoints.length > 20) {
    throw new Error("An obby scene plan requires 2–20 checkpoints.");
  }

  const objects: BlenderSceneObject[] = [];
  const addPad = (
    name: string,
    position: RobloxPosition,
    color: string,
    scale: [number, number, number],
  ) => {
    objects.push({
      name,
      primitive: "CUBE",
      location: toBlenderPosition(position),
      rotation_degrees: [0, 0, 0],
      scale: [...scale],
      material: {
        name: name + " Material",
        base_color: color,
        metallic: 0,
        roughness: 0.65,
      },
    });
  };

  input.checkpoints.forEach((position, index) => {
    addPad(
      index === 0 ? "Start Platform" : "Checkpoint " + (index + 1),
      position,
      index === 0 ? "#46AA5F" : "#468CE6",
      PLATFORM_SCALE,
    );
  });
  addPad("Finish Platform", input.finishPosition, "#F5BE37", PLATFORM_SCALE);

  const routePoints = [...input.checkpoints, input.finishPosition];
  for (let segment = 0; segment < routePoints.length - 1; segment += 1) {
    const start = routePoints[segment]!;
    const end = routePoints[segment + 1]!;
    for (let step = 1; step <= 2; step += 1) {
      const alpha = step / 3;
      const arcHeight = Math.sin(alpha * Math.PI) * 3;
      const position: RobloxPosition = [
        start[0] + (end[0] - start[0]) * alpha,
        start[1] + (end[1] - start[1]) * alpha + arcHeight,
        start[2] + (end[2] - start[2]) * alpha,
      ];
      addPad("Path " + (segment + 1) + " Step " + step, position, "#919BAA", STEP_SCALE);
    }
  }

  if (objects.length > 100) {
    throw new Error("The generated Blender scene exceeds the add-on's 100-object limit.");
  }

  return {
    schema_version: 1,
    name: "Lumquo Roblox Obby Blockout",
    objects,
  };
}
