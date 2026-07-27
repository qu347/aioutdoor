import path from "node:path";
import u from "@/utils";
import type {
  ToonFlowMediaGraph,
  ToonFlowMediaShot,
  ToonFlowVideoCandidate,
  ToonFlowVideoTrack,
} from "@/services/localization/media/types";

interface StoryboardRow {
  id: number;
  index: number | string;
  trackId: number | null;
  duration: number | string | null;
}

interface VideoTrackRow {
  id: number;
  videoId: number | null;
  selectVideoId: number | null;
  duration: number | string | null;
  state: string | null;
}

interface VideoRow {
  id: number;
  videoTrackId: number;
  filePath: string | null;
  state: string | null;
  time: number | null;
}

function finiteNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function resolveOssPath(filePath: string | null): string | null {
  if (!filePath) return null;
  const relativePath = filePath.replace(/^[/\\]+/, "");
  const root = u.getPath("oss");
  const absolutePath = path.resolve(root, ...relativePath.split(/[\\/]+/));
  const relativeToRoot = path.relative(root, absolutePath);
  if (
    relativeToRoot.startsWith("..") ||
    path.isAbsolute(relativeToRoot)
  ) {
    return null;
  }
  return absolutePath;
}

export default class ToonFlowMediaRepository {
  async load(projectId: number, episodeId: number): Promise<ToonFlowMediaGraph> {
    const storyboardRows = (await u
      .db<StoryboardRow>("o_storyboard")
      .where({ projectId, scriptId: episodeId })
      .select("id", "index", "trackId", "duration")
      .orderByRaw("CAST(`index` AS INTEGER) ASC")
      .orderBy("id", "asc")) as StoryboardRow[];

    const trackIds = [
      ...new Set(
        storyboardRows
          .map((row) => finiteNumber(row.trackId))
          .filter((value): value is number => value !== null),
      ),
    ];

    const trackRows =
      trackIds.length === 0
        ? []
        : ((await u
            .db<VideoTrackRow>("o_videoTrack")
            .whereIn("id", trackIds)
            .select(
              "id",
              "videoId",
              "selectVideoId",
              "duration",
              "state",
            )) as VideoTrackRow[]);
    const videoRows =
      trackIds.length === 0
        ? []
        : ((await u
            .db<VideoRow>("o_video")
            .whereIn("videoTrackId", trackIds)
            .select(
              "id",
              "videoTrackId",
              "filePath",
              "state",
              "time",
            )
            .orderBy("id", "asc")) as VideoRow[]);

    const trackById = new Map<number, ToonFlowVideoTrack>(
      trackRows.map((row) => [
        Number(row.id),
        {
          id: Number(row.id),
          videoId: finiteNumber(row.videoId),
          selectVideoId: finiteNumber(row.selectVideoId),
          nominalDuration: finiteNumber(row.duration),
          state: row.state ?? null,
        },
      ]),
    );
    const videosByTrackId = new Map<number, ToonFlowVideoCandidate[]>();
    for (const row of videoRows) {
      const trackId = Number(row.videoTrackId);
      const candidates = videosByTrackId.get(trackId) ?? [];
      candidates.push({
        id: Number(row.id),
        videoTrackId: trackId,
        relativeFilePath: row.filePath ?? null,
        absoluteFilePath: resolveOssPath(row.filePath),
        state: row.state ?? null,
        createdAt: finiteNumber(row.time),
      });
      videosByTrackId.set(trackId, candidates);
    }

    const shots: ToonFlowMediaShot[] = storyboardRows.map((row) => {
      const trackId = finiteNumber(row.trackId);
      return {
        shotId: Number(row.id),
        shotIndex: Number(row.index),
        trackId,
        nominalDuration: finiteNumber(row.duration),
        track: trackId === null ? null : trackById.get(trackId) ?? null,
        videoCandidates:
          trackId === null ? [] : videosByTrackId.get(trackId) ?? [],
      };
    });

    return { projectId, episodeId, shots };
  }
}
