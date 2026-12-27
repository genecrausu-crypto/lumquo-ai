export type VersionedProjectArtifact = {
  id: string;
  name: string;
  version: number;
  created_at: string;
};

export type ProjectArtifactVersionGroup<T extends VersionedProjectArtifact> = {
  name: string;
  latest: T;
  versions: T[];
};

/** Group artifact revisions by name without mutating the workspace query result. */
export function groupProjectArtifacts<T extends VersionedProjectArtifact>(
  artifacts: T[],
): ProjectArtifactVersionGroup<T>[] {
  const grouped = new Map<string, T[]>();

  for (const artifact of artifacts) {
    if (!artifact.name.trim() || !Number.isInteger(artifact.version) || artifact.version < 1) continue;
    const versions = grouped.get(artifact.name) ?? [];
    versions.push(artifact);
    grouped.set(artifact.name, versions);
  }

  return [...grouped.entries()]
    .map(([name, entries]) => {
      const versions = [...entries].sort((left, right) => {
        const versionDifference = right.version - left.version;
        if (versionDifference !== 0) return versionDifference;
        return (Date.parse(right.created_at) || 0) - (Date.parse(left.created_at) || 0);
      });
      return { name, latest: versions[0]!, versions };
    })
    .sort((left, right) => {
      const recencyDifference =
        (Date.parse(right.latest.created_at) || 0) - (Date.parse(left.latest.created_at) || 0);
      return recencyDifference || left.name.localeCompare(right.name);
    });
}
