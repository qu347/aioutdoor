import path from "node:path";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import u from "@/utils";
import type { TranslatedDialogueDocument } from "@/services/localization/dialogue/types";
import DialogueTimelineMapper from "@/services/localization/media/DialogueTimelineMapper";
import MediaDerivedSrtService from "@/services/localization/media/MediaDerivedSrtService";
import RenderManifestBuilder from "@/services/localization/media/RenderManifestBuilder";
import SubtitleVideoRenderer from "@/services/localization/media/SubtitleVideoRenderer";
import ToonFlowMediaRepository from "@/services/localization/media/ToonFlowMediaRepository";

function argument(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function requiredNumberArgument(name: string): number {
  const raw = argument(name);
  const value = raw === undefined ? Number.NaN : Number(raw);
  if (!Number.isFinite(value)) {
    throw new Error(`Missing or invalid --${name}`);
  }
  return value;
}

async function main() {
  void u;
  const projectId = requiredNumberArgument("project");
  const episodeId = requiredNumberArgument("episode");
  const outputDirectory = path.resolve(argument("output-dir") ?? ".");
  const dialogueFile = path.resolve(
    argument("dialogue") ?? path.join(outputDirectory, "dialogue.en.json"),
  );
  const finalVideoPath = argument("final-video")
    ? path.resolve(argument("final-video")!)
    : undefined;

  const translated = JSON.parse(
    await readFile(dialogueFile, "utf8"),
  ) as TranslatedDialogueDocument;
  const graph = await new ToonFlowMediaRepository().load(
    projectId,
    episodeId,
  );
  const manifest = await new RenderManifestBuilder().build(
    graph,
    finalVideoPath,
  );
  const timed = new DialogueTimelineMapper().map(translated, manifest);
  const subtitle = new MediaDerivedSrtService().generate(timed);
  const files = {
    renderManifest: path.join(outputDirectory, "render-manifest.json"),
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
  let notRenderedReason: string | null = null;
  if (process.argv.includes("--render")) {
    if (!finalVideoPath) {
      notRenderedReason = "--final-video is required with --render.";
    } else if (manifest.totalDuration === null) {
      notRenderedReason =
        "The selected-media timeline is incomplete; rendering was skipped.";
    } else if (subtitle.cues.length === 0) {
      notRenderedReason = "No media-derived subtitle cues are available.";
    } else {
      renderResult = await new SubtitleVideoRenderer().render(
        finalVideoPath,
        files.subtitle,
        files.outputVideo,
      );
    }
  }
  console.log(
    JSON.stringify(
      {
        files,
        coverage: manifest.coverage,
        calculatedTimelineDuration: manifest.totalDuration,
        finalVideo: manifest.finalVideo,
        subtitleMetadata: subtitle.metadata,
        renderResult,
        notRenderedReason,
      },
      null,
      2,
    ),
  );
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    const { db, dbReady } = await import("@/utils/db");
    await dbReady;
    await db.destroy();
  });
