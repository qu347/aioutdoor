import crypto from "node:crypto";
import express from "express";
import path from "node:path";
import { z } from "zod";
import { success, error } from "@/lib/responseFormat";
import { validateFields } from "@/middleware/middleware";
import u from "@/utils";
import VoicePreviewService from "@/services/localization/voice/VoicePreviewService";

const router = express.Router();

export default router.post(
  "/",
  validateFields({
    projectId: z.number(),
    episodeId: z.number(),
    characterId: z.number(),
    characterName: z.string(),
    dialogueId: z.string(),
    text: z.string().min(1).max(500),
    provider: z.literal("windows-sapi"),
    voiceId: z.string().min(1),
    targetLanguage: z.literal("en-US"),
  }),
  async (req, res) => {
    try {
      const hash = crypto
        .createHash("sha256")
        .update(
          `${req.body.characterId}\0${req.body.voiceId}\0${req.body.text}`,
        )
        .digest("hex")
        .slice(0, 16);
      const outputDirectory = u.getPath([
        "localization",
        String(req.body.projectId),
        String(req.body.episodeId),
        "voice-previews",
      ]);
      const outputFile = path.join(
        outputDirectory,
        `character-${req.body.characterId}-${hash}.wav`,
      );
      const result = await new VoicePreviewService().create({
        ...req.body,
        outputFile,
        style: null,
        speakingRate: null,
        pitch: null,
      });
      res
        .status(result.status === "completed" ? 200 : 422)
        .send(
          result.status === "completed"
            ? success(result)
            : error(result.errorMessage ?? "Voice preview failed.", result),
        );
    } catch (err) {
      const message = u.error(err).message;
      console.error("[createVoicePreview]", message);
      res.status(500).send(error(message));
    }
  },
);
