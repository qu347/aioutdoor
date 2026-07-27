export interface ToonFlowProjectSource {
  id: number;
  name: string | null;
}

export interface ToonFlowScriptSource {
  id: number;
  projectId: number;
  name: string | null;
  content: string;
}

export interface ToonFlowStoryboardSource {
  id: number;
  index: number | null;
  trackId: number | null;
  duration: string | null;
  videoDesc: string;
}

export interface ToonFlowAssetSource {
  id: number;
  name: string;
  type: string;
  describe: string | null;
  assetsId: number | null;
}

export interface ToonFlowAssetLink {
  assetId: number;
  storyboardId?: number;
  scriptId?: number;
}

export interface ToonFlowDialogueSource {
  project: ToonFlowProjectSource;
  script: ToonFlowScriptSource;
  storyboards: ToonFlowStoryboardSource[];
  assets: ToonFlowAssetSource[];
  storyboardAssetLinks: ToonFlowAssetLink[];
  scriptAssetLinks: ToonFlowAssetLink[];
}

export interface DialogueSourceRepository {
  loadEpisode(projectId: number, episodeId: number): Promise<ToonFlowDialogueSource>;
}

function requiredNumber(value: number | null | undefined, label: string): number {
  if (typeof value !== "number") throw new Error(`Missing numeric field: ${label}`);
  return value;
}

export class ToonFlowDialogueRepository implements DialogueSourceRepository {
  async loadEpisode(projectId: number, episodeId: number): Promise<ToonFlowDialogueSource> {
    const { default: db, schemaReady } = await import("@/utils/db");
    await schemaReady;
    const projectRow = await db("o_project").where({ id: projectId }).first();
    if (!projectRow) throw new Error(`Project not found: ${projectId}`);

    const scriptRow = await db("o_script").where({ id: episodeId, projectId }).first();
    if (!scriptRow) {
      throw new Error(`Episode/script not found: projectId=${projectId}, episodeId=${episodeId}`);
    }

    const storyboardRows = await db("o_storyboard").where({ projectId, scriptId: episodeId });
    const storyboardIds = storyboardRows
      .map((row) => row.id)
      .filter((id): id is number => typeof id === "number");

    const storyboardAssetRows = storyboardIds.length
      ? await db("o_assets2Storyboard").whereIn("storyboardId", storyboardIds)
      : [];
    const scriptAssetRows = await db("o_scriptAssets").where({ scriptId: episodeId });

    // Project-level assets are intentionally loaded as the final speaker fallback.
    const assetRows = await db("o_assets").where({ projectId });

    const storyboards = storyboardRows
      .map<ToonFlowStoryboardSource>((row) => ({
        id: requiredNumber(row.id, "o_storyboard.id"),
        index: typeof row.index === "number" ? row.index : null,
        trackId: typeof row.trackId === "number" ? row.trackId : null,
        duration: row.duration ?? null,
        videoDesc: row.videoDesc ?? "",
      }))
      .sort((a, b) => {
        const aIndex = a.index ?? Number.MAX_SAFE_INTEGER;
        const bIndex = b.index ?? Number.MAX_SAFE_INTEGER;
        return aIndex - bIndex || a.id - b.id;
      });

    return {
      project: {
        id: requiredNumber(projectRow.id, "o_project.id"),
        name: projectRow.name ?? null,
      },
      script: {
        id: requiredNumber(scriptRow.id, "o_script.id"),
        projectId: requiredNumber(scriptRow.projectId, "o_script.projectId"),
        name: scriptRow.name ?? null,
        content: scriptRow.content ?? "",
      },
      storyboards,
      assets: assetRows.map((row) => ({
        id: requiredNumber(row.id, "o_assets.id"),
        name: row.name?.trim() || `asset-${row.id}`,
        type: row.type ?? "",
        describe: row.describe ?? null,
        assetsId: typeof row.assetsId === "number" ? row.assetsId : null,
      })),
      storyboardAssetLinks: storyboardAssetRows.map((row) => ({
        storyboardId: requiredNumber(row.storyboardId, "o_assets2Storyboard.storyboardId"),
        assetId: requiredNumber(row.assetId, "o_assets2Storyboard.assetId"),
      })),
      scriptAssetLinks: scriptAssetRows.map((row) => ({
        scriptId: requiredNumber(row.scriptId, "o_scriptAssets.scriptId"),
        assetId: requiredNumber(row.assetId, "o_scriptAssets.assetId"),
      })),
    };
  }
}

export default ToonFlowDialogueRepository;
