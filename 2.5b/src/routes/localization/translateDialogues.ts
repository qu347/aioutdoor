import express from "express";
import path from "path";
import { mkdir, writeFile } from "fs/promises";
import { z } from "zod";
import { success, error } from "@/lib/responseFormat";
import { validateFields } from "@/middleware/middleware";
import u from "@/utils";
import StructuredScriptAdapter from "@/services/localization/dialogue/StructuredScriptAdapter";
import StructuredDialogueTranslationService from "@/services/localization/dialogue/StructuredDialogueTranslationService";
import StructuredDialogueSrtService from "@/services/localization/dialogue/StructuredDialogueSrtService";

const router = express.Router();

export default router.post(
  "/",
  validateFields({
    projectId: z.number(),
    episodeId: z.number(),
    sourceLanguage: z.string().optional(),
    targetLanguage: z.string().optional(),
  }),
  async (req, res) => {
    try {
      const { projectId, episodeId } = req.body;
      const source = await new StructuredScriptAdapter().extract(
        projectId,
        episodeId,
        req.body.sourceLanguage ?? "zh-CN",
      );
      const translated =
        await new StructuredDialogueTranslationService().translate(
          source,
          req.body.targetLanguage ?? "en-US",
        );
      const subtitle = new StructuredDialogueSrtService().generate(translated);
      const outputDirectory = u.getPath([
        "localization",
        String(projectId),
        String(episodeId),
      ]);
      const jsonFile = path.join(outputDirectory, "dialogue.en.json");
      const srtFile = path.join(outputDirectory, "dialogue.en.srt");
      const srtMetadataFile = path.join(
        outputDirectory,
        "dialogue.en.srt.metadata.json",
      );
      await mkdir(outputDirectory, { recursive: true });
      await Promise.all([
        writeFile(jsonFile, `${JSON.stringify(translated, null, 2)}\n`, "utf8"),
        writeFile(srtFile, subtitle.srt, "utf8"),
        writeFile(
          srtMetadataFile,
          `${JSON.stringify(
            {
              timingMode: subtitle.timingMode,
              timingSource: subtitle.timingSource,
              warning: subtitle.warning,
              cueCount: subtitle.cues.length,
            },
            null,
            2,
          )}\n`,
          "utf8",
        ),
      ]);
      res.status(200).send(
        success({
          jsonFile,
          srtFile,
          srtMetadataFile,
          document: translated,
        }),
      );
    } catch (err) {
      const message = u.error(err).message;
      console.error("[translateDialogues]", message);
      res.status(500).send(error(message));
    }
  },
);
