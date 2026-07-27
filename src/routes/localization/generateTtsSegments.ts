import { readFile } from "node:fs/promises";
import express from "express";
import { z } from "zod";
import { error, success } from "@/lib/responseFormat";
import { validateFields } from "@/middleware/middleware";
import type { MediaTimedDialogueDocument } from "@/services/localization/media/types";
import StructuredTtsSegmentService from "@/services/localization/tts/StructuredTtsSegmentService";
import type { Phase3bReadinessDocument } from "@/services/localization/tts/types";
import type { CharacterVoiceMappingDocument } from "@/services/localization/voice/types";

const router = express.Router();

function safeMessage(value: unknown): string {
  const message = value instanceof Error ? value.message : String(value);
  const secret = process.env.SILICONFLOW_API_KEY?.trim() ?? "";
  return secret ? message.replaceAll(secret, "[REDACTED]") : message;
}

async function readJson<T>(filePath: string): Promise<T> {
  return JSON.parse(await readFile(filePath, "utf8")) as T;
}

export default router.post(
  "/",
  validateFields({
    dialogueFile: z.string().min(1),
    mappingFile: z.string().min(1),
    readinessFile: z.string().min(1),
    outputDirectory: z.string().min(1),
    expectedDialogueCount: z.number().int().positive().optional(),
  }),
  async (req, res) => {
    try {
      const [dialogues, mapping, readiness] = await Promise.all([
        readJson<MediaTimedDialogueDocument>(req.body.dialogueFile),
        readJson<CharacterVoiceMappingDocument>(req.body.mappingFile),
        readJson<Phase3bReadinessDocument>(req.body.readinessFile),
      ]);
      const result = await new StructuredTtsSegmentService().generate({
        dialogues,
        mapping,
        readiness,
        outputDirectory: req.body.outputDirectory,
        expectedDialogueCount: req.body.expectedDialogueCount ?? 18,
      });
      res.send(
        success({
          manifestFile: result.manifestFile,
          fitReportFile: result.fitReportFile,
          summary: result.manifest.summary,
          durationFit: {
            fits: result.fitReport.fits,
            slightlyOver: result.fitReport.slightlyOver,
            materiallyOver: result.fitReport.materiallyOver,
            severelyOver: result.fitReport.severelyOver,
            missingTiming: result.fitReport.missingTiming,
          },
        }),
      );
    } catch (caught) {
      const message = safeMessage(caught);
      console.error("[generateTtsSegments]", message);
      res.status(422).send(error(message));
    }
  },
);
