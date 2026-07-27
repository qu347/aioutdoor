import path from "node:path";
import { createRequire } from "node:module";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import type { TranslatedDialogueDocument } from "@/services/localization/dialogue/types";
import DialogueTimelineMapper from "@/services/localization/media/DialogueTimelineMapper";
import MediaDerivedSrtService from "@/services/localization/media/MediaDerivedSrtService";
import MediaProbeService from "@/services/localization/media/MediaProbeService";
import SubtitleVideoRenderer from "@/services/localization/media/SubtitleVideoRenderer";
import type {
  MediaWarning,
  RenderManifest,
  RenderManifestShot,
} from "@/services/localization/media/types";

interface SequenceSource {
  filePath: string;
  relativePath: string;
  sha256: string;
  physicalCopies: number;
}

interface SequenceSlot {
  slotIndex: number;
  expectedSourceIndex: number;
  bestSourceIndex: number;
  expectedCorrelation: number;
  confidenceGap: number;
  exactBestMatch: boolean;
}

interface SequenceVerification {
  method: string;
  projectId: number;
  sourceCount: number;
  exactBestMatchCount: number;
  minimumExpectedCorrelation: number;
  averageExpectedCorrelation: number;
  sources: SequenceSource[];
  slots: SequenceSlot[];
}

interface StoryboardRow {
  shotId: number;
  shotIndex: number;
  trackId: number | null;
  nominalDuration: number | null;
}

interface VideoRow {
  id: number;
  videoTrackId: number;
  filePath: string;
}

interface ReadonlyDatabase {
  pragma(
    source: string,
    options: { simple: true },
  ): unknown;
  prepare(source: string): {
    all(...parameters: unknown[]): unknown[];
  };
  close(): void;
}

const require = createRequire(__filename);
const Database = require("better-sqlite3") as new (
  filename: string,
  options: { readonly: true; fileMustExist: true },
) => ReadonlyDatabase;

function argument(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function requiredPathArgument(name: string): string {
  const value = argument(name);
  if (!value) throw new Error(`Missing --${name}`);
  return path.resolve(value);
}

function round(value: number): number {
  return Number(value.toFixed(6));
}

async function main() {
  const oldDatabasePath = requiredPathArgument("old-db");
  const sequencePath = requiredPathArgument("sequence-verification");
  const dialoguePath = requiredPathArgument("dialogue");
  const finalVideoPath = requiredPathArgument("final-video");
  const outputDirectory = path.resolve(argument("output-dir") ?? ".");
  const sequence = JSON.parse(
    await readFile(sequencePath, "utf8"),
  ) as SequenceVerification;
  const dialogues = JSON.parse(
    await readFile(dialoguePath, "utf8"),
  ) as TranslatedDialogueDocument;

  if (sequence.projectId !== dialogues.projectId) {
    throw new Error("Sequence verification and dialogue project do not match.");
  }
  if (
    sequence.sourceCount !== sequence.sources.length ||
    sequence.sources.length !== sequence.slots.length ||
    sequence.exactBestMatchCount !== sequence.sourceCount ||
    sequence.slots.some(
      (slot) =>
        !slot.exactBestMatch ||
        slot.bestSourceIndex !== slot.expectedSourceIndex,
    )
  ) {
    throw new Error(
      "Content verification does not prove one exact source match per slot.",
    );
  }

  const database = new Database(oldDatabasePath, {
    readonly: true,
    fileMustExist: true,
  });
  const quickCheck = database.pragma("quick_check", {
    simple: true,
  });
  if (quickCheck !== "ok") {
    database.close();
    throw new Error(`Old database quick_check failed: ${quickCheck}`);
  }
  const shots = database
    .prepare(
      `select s.id as shotId, s.[index] as shotIndex, s.trackId,
              t.duration as nominalDuration
         from o_storyboard s
         left join o_videoTrack t on t.id = s.trackId
        where s.projectId = ? and s.scriptId = ?
        order by s.[index] asc, s.id asc`,
    )
    .all(dialogues.projectId, dialogues.episodeId) as StoryboardRow[];
  const videoRows = database
    .prepare(
      `select id, videoTrackId, filePath
         from o_video
        where projectId = ?`,
    )
    .all(dialogues.projectId) as VideoRow[];
  database.close();

  if (shots.length !== sequence.sources.length) {
    throw new Error(
      `Storyboard count ${shots.length} does not match recovered source count ${sequence.sources.length}.`,
    );
  }
  const videoByName = new Map(
    videoRows.map((video) => [
      path.basename(video.filePath).toLowerCase(),
      video,
    ]),
  );
  const probeService = new MediaProbeService();
  const warnings: MediaWarning[] = [
    {
      code: "WEBAV_EDIT_METADATA_NOT_PERSISTED",
      message:
        "WebAV trim, playback-rate, transition and gap metadata was not persisted; recovered boundaries use probed source durations in content-verified order.",
    },
  ];
  const manifestShots: RenderManifestShot[] = [];
  const recoveredShots: Array<Record<string, unknown>> = [];
  let cursor = 0;

  for (let index = 0; index < sequence.sources.length; index += 1) {
    const source = sequence.sources[index];
    const slot = sequence.slots[index];
    const storyboard = shots[index];
    const probe = await probeService.probe(source.filePath);
    if (!probe.ok) {
      throw new Error(
        `Recovered source ${index} could not be probed: ${probe.errorMessage}`,
      );
    }
    const video = videoByName.get(
      path.basename(source.filePath).toLowerCase(),
    );
    const shotWarnings: MediaWarning[] = [];
    if (!video) {
      const warning: MediaWarning = {
        code: "WEBAV_ORPHAN_MEDIA_ROW",
        message:
          "The content-verified WebAV source exists in OSS/OPFS but its o_video row is no longer present.",
        shotId: storyboard.shotId,
        shotIndex: storyboard.shotIndex,
        trackId: storyboard.trackId,
        details: {
          fileName: path.basename(source.filePath),
          contentSha256: source.sha256,
        },
      };
      warnings.push(warning);
      shotWarnings.push(warning);
    } else if (video.videoTrackId !== storyboard.trackId) {
      throw new Error(
        `Recovered video ${video.id} belongs to track ${video.videoTrackId}, expected ${storyboard.trackId}.`,
      );
    }

    const timelineStart = round(cursor);
    const timelineEnd = round(cursor + probe.duration);
    cursor = timelineEnd;
    const recoveryEvidence = [
      {
        source: "chromium-file-system-leveldb",
        detail: `${source.physicalCopies} OPFS physical copies share this SHA-256.`,
      },
      {
        source: "final-mp4-content-correlation",
        detail: `Slot ${slot.slotIndex} best match is source ${slot.bestSourceIndex}; correlation=${slot.expectedCorrelation.toFixed(6)}, confidenceGap=${slot.confidenceGap.toFixed(6)}.`,
      },
      {
        source: "toonflow-storyboard-order",
        detail: `Mapped to o_storyboard.index=${storyboard.shotIndex}, shotId=${storyboard.shotId}, trackId=${storyboard.trackId}.`,
      },
    ];
    manifestShots.push({
      shotId: storyboard.shotId,
      shotIndex: storyboard.shotIndex,
      trackId: storyboard.trackId,
      videoId: video?.id ?? null,
      filePath: source.filePath,
      relativeFilePath: source.relativePath,
      nominalDuration: storyboard.nominalDuration,
      mediaDuration: probe.duration,
      timelineStart,
      timelineEnd,
      videoCodec: probe.videoCodec,
      audioCodec: probe.audioCodec,
      width: probe.width,
      height: probe.height,
      frameRate: probe.frameRate,
      sampleRate: probe.sampleRate,
      contentSha256: source.sha256,
      recoveryEvidence,
      warnings: shotWarnings,
    });
    recoveredShots.push({
      slotIndex: index,
      shotId: storyboard.shotId,
      shotIndex: storyboard.shotIndex,
      trackId: storyboard.trackId,
      videoId: video?.id ?? null,
      filePath: source.filePath,
      relativeFilePath: source.relativePath,
      contentSha256: source.sha256,
      opfsPhysicalCopies: source.physicalCopies,
      timelineStart,
      timelineEnd,
      mediaDuration: probe.duration,
      trimStart: null,
      trimEnd: null,
      playbackRate: null,
      transitionIn: null,
      transitionOut: null,
      mediaExact: false,
      contentVerification: {
        exactBestMatch: slot.exactBestMatch,
        correlation: slot.expectedCorrelation,
        confidenceGap: slot.confidenceGap,
      },
      evidence: recoveryEvidence,
    });
  }

  const finalProbe = await probeService.probe(finalVideoPath);
  if (!finalProbe.ok) throw new Error(finalProbe.errorMessage);
  const totalDuration = round(cursor);
  const durationDifference = round(finalProbe.duration - totalDuration);
  warnings.push({
    code: "FINAL_DURATION_DIFFERENCE",
    message:
      "Final MP4 duration differs from the sum of probed recovered source durations; probe values were not altered to force equality.",
    details: {
      calculatedTimelineDuration: totalDuration,
      finalMp4Duration: finalProbe.duration,
      durationDifference,
    },
  });

  const manifest: RenderManifest = {
    schemaVersion: "1.0",
    provider: "toonflow-webav-opfs-recovered",
    projectId: dialogues.projectId,
    episodeId: dialogues.episodeId,
    selectionField:
      "webav-opfs-leveldb-and-content-verification",
    ordering: "o_storyboard.index-ascending",
    timelineModel: {
      trim: "not-persisted",
      transition: "not-persisted",
      playbackRate: "not-persisted",
      interpolation: "not-persisted",
      introOutro: "not-persisted",
      blankGap: "not-persisted",
    },
    createdAt: new Date().toISOString(),
    shots: manifestShots,
    totalDuration,
    coverage: {
      totalShots: shots.length,
      shotsWithSelectedVideo: manifestShots.length,
      shotsWithoutSelectedVideo: 0,
      existingMediaCount: manifestShots.length,
      missingMediaCount: 0,
      probeSuccessCount: manifestShots.length,
      probeFailureCount: 0,
    },
    finalVideo: {
      filePath: finalVideoPath,
      exists: true,
      duration: finalProbe.duration,
      videoCodec: finalProbe.videoCodec,
      audioCodec: finalProbe.audioCodec,
      width: finalProbe.width,
      height: finalProbe.height,
      frameRate: finalProbe.frameRate,
      sampleRate: finalProbe.sampleRate,
      durationDifference,
      error: null,
    },
    warnings,
  };
  const recoveredTimeline = {
    schemaVersion: "1.0",
    provider: "toonflow-webav-opfs-recovered",
    recoveryDecision:
      "credible-for-shot-order-and-shot-media-boundaries",
    projectId: dialogues.projectId,
    episodeId: dialogues.episodeId,
    createdAt: new Date().toISOString(),
    storageEvidence: {
      localStorageTimelineFound: false,
      indexedDatabaseCount: 0,
      opfsEntryCount: 220,
      sequenceVerificationMethod: sequence.method,
      exactBestMatchCount: sequence.exactBestMatchCount,
      sourceCount: sequence.sourceCount,
      minimumExpectedCorrelation:
        sequence.minimumExpectedCorrelation,
      averageExpectedCorrelation:
        sequence.averageExpectedCorrelation,
    },
    limitations: {
      trim: "not-persisted",
      playbackRate: "not-persisted",
      transition: "not-persisted",
      blankGap: "not-persisted",
      dialogueTiming: "not-media-exact",
    },
    totalDuration,
    finalMp4Duration: finalProbe.duration,
    durationDifference,
    shots: recoveredShots,
    warnings,
  };
  const timed = new DialogueTimelineMapper().map(
    dialogues,
    manifest,
  );
  const subtitle = new MediaDerivedSrtService().generate(timed);
  const files = {
    recoveredTimeline: path.join(
      outputDirectory,
      "webav-timeline-recovered.json",
    ),
    renderManifest: path.join(
      outputDirectory,
      "render-manifest.json",
    ),
    timedDialogues: path.join(
      outputDirectory,
      "dialogue.en.timed.json",
    ),
    subtitle: path.join(
      outputDirectory,
      "dialogue.en.media-derived.srt",
    ),
    subtitleMetadata: path.join(
      outputDirectory,
      "dialogue.en.media-derived.srt.metadata.json",
    ),
    outputVideo: path.join(outputDirectory, "output.en-sub.mp4"),
  };
  await mkdir(outputDirectory, { recursive: true });
  await Promise.all([
    writeFile(
      files.recoveredTimeline,
      `${JSON.stringify(recoveredTimeline, null, 2)}\n`,
      "utf8",
    ),
    writeFile(
      files.renderManifest,
      `${JSON.stringify(manifest, null, 2)}\n`,
      "utf8",
    ),
    writeFile(
      files.timedDialogues,
      `${JSON.stringify(timed, null, 2)}\n`,
      "utf8",
    ),
    writeFile(files.subtitle, subtitle.srt, "utf8"),
    writeFile(
      files.subtitleMetadata,
      `${JSON.stringify(subtitle.metadata, null, 2)}\n`,
      "utf8",
    ),
  ]);

  let renderResult = null;
  if (process.argv.includes("--render")) {
    renderResult = await new SubtitleVideoRenderer().render(
      finalVideoPath,
      files.subtitle,
      files.outputVideo,
    );
  }
  console.log(
    JSON.stringify(
      {
        files,
        coverage: manifest.coverage,
        totalDuration,
        finalMp4Duration: finalProbe.duration,
        durationDifference,
        subtitleMetadata: subtitle.metadata,
        renderResult,
      },
      null,
      2,
    ),
  );
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
