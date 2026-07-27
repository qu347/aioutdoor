import express from "express";
import path from "node:path";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { z } from "zod";
import { success, error } from "@/lib/responseFormat";
import { validateFields } from "@/middleware/middleware";
import u from "@/utils";
import type { TranslatedDialogueDocument } from "@/services/localization/dialogue/types";
import DialogueTimelineMapper from "@/services/localization/media/DialogueTimelineMapper";
import MediaDerivedSrtService from "@/services/localization/media/MediaDerivedSrtService";
import RenderManifestBuilder from "@/services/localization/media/RenderManifestBuilder";
import SubtitleVideoRenderer from "@/services/localization/media/SubtitleVideoRenderer";
import ToonFlowMediaRepository from "@/services/localization/media/ToonFlowMediaRepository";

const router = express.Router();

export default router.post(
  "/",
  validateFields({
    projectId: z.number(),
    episodeId: z.number(),
    finalVideoPath: z.string().optional(),
    renderSubtitleVideo: z.boolean().optional(),
  }),
  async (req, res) => {
    try {
      const { projectId, episodeId } = req.body;
      const outputDirectory = u.getPath([
        "localization",
        String(projectId),
        String(episodeId),
      ]);
      const dialogueFile = path.join(outputDirectory, "dialogue.en.json");
      const translated = JSON.parse(
        await readFile(dialogueFile, "utf8"),
      ) as TranslatedDialogueDocument;
      const graph = await new ToonFlowMediaRepository().load(
        projectId,
        episodeId,
      );
      const manifest = await new RenderManifestBuilder().build(
        graph,
        req.body.finalVideoPath,
      );
      const timed = new DialogueTimelineMapper().map(
        translated,
        manifest,
      );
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
      if (req.body.renderSubtitleVideo) {
        if (!req.body.finalVideoPath) {
          notRenderedReason = "finalVideoPath is required for rendering.";
        } else if (manifest.totalDuration === null) {
          notRenderedReason =
            "The selected-media timeline is incomplete; subtitle video rendering was not attempted.";
        } else if (subtitle.cues.length === 0) {
          notRenderedReason =
            "No media-derived subtitle cues are available.";
        } else {
          renderResult = await new SubtitleVideoRenderer().render(
            req.body.finalVideoPath,
            files.subtitle,
            files.outputVideo,
          );
        }
      }
      res.status(200).send(
        success({
          files,
          manifest,
          subtitleMetadata: subtitle.metadata,
          renderResult,
          notRenderedReason,
        }),
      );
    } catch (err) {
      const message = u.error(err).message;
      console.error("[buildMediaTimeline]", message);
      res.status(500).send(error(message));
    }
  },
);
