import crypto from "node:crypto";
import path from "node:path";
import express from "express";
import { z } from "zod";
import { error, success } from "@/lib/responseFormat";
import { validateFields } from "@/middleware/middleware";
import ProductionVoicePreviewService from "@/services/localization/tts/ProductionVoicePreviewService";
import u from "@/utils";

const router = express.Router();

export default router.post(
  "/",
  validateFields({
    projectId: z.number(),
    episodeId: z.number(),
    castingKey: z.string().min(1).max(80),
    characterId: z.number().nullable(),
    characterName: z.string().min(1).max(100),
    dialogueId: z.string().min(1).max(160),
    text: z.string().min(1).max(1000),
    provider: z.literal("siliconflow"),
    model: z.literal("FunAudioLLM/CosyVoice2-0.5B").optional(),
    voiceId: z.string().min(1).max(160),
    targetLanguage: z.literal("en-US"),
    style: z.string().min(1).max(80).nullable(),
    speakingRate: z.number().min(0.25).max(4).nullable(),
    gain: z.number().min(-10).max(10).optional(),
    responseFormat: z.literal("wav").optional(),
    sampleRate: z.literal(44100).optional(),
    stream: z.literal(false).optional(),
    pitch: z.null(),
  }),
  async (req, res) => {
    try {
      const cacheIdentity = JSON.stringify({
        castingKey: req.body.castingKey,
        dialogueId: req.body.dialogueId,
        text: req.body.text,
        model: req.body.model ?? "FunAudioLLM/CosyVoice2-0.5B",
        voiceId: req.body.voiceId,
        locale: req.body.targetLanguage,
        style: req.body.style,
        rate: req.body.speakingRate,
        gain: req.body.gain ?? 0,
        format: req.body.responseFormat ?? "wav",
        sampleRate: req.body.sampleRate ?? 44100,
        pitch: req.body.pitch,
        provider: req.body.provider,
      });
      const hash = crypto
        .createHash("sha256")
        .update(cacheIdentity)
        .digest("hex")
        .slice(0, 16);
      const outputDirectory = u.getPath([
        "localization",
        String(req.body.projectId),
        String(req.body.episodeId),
        "production-voice-previews",
      ]);
      const outputPath = path.join(
        outputDirectory,
        `${req.body.castingKey.replace(/[^a-zA-Z0-9_-]+/gu, "-")}-${hash}.wav`,
      );
      const rawOutputPath = path.join(
        outputDirectory,
        `${req.body.castingKey.replace(/[^a-zA-Z0-9_-]+/gu, "-")}-${hash}.raw-44100.wav`,
      );
      const result = await new ProductionVoicePreviewService().create({
        ...req.body,
        model: req.body.model ?? "FunAudioLLM/CosyVoice2-0.5B",
        gain: req.body.gain ?? 0,
        responseFormat: req.body.responseFormat ?? "wav",
        sampleRate: req.body.sampleRate ?? 44100,
        stream: false,
        outputPath,
        rawOutputPath,
      });
      res
        .status(result.status === "completed" ? 200 : 422)
        .send(
          result.status === "completed"
            ? success(result)
            : error(
                result.errorMessage ?? "Production voice preview failed.",
                result,
              ),
        );
    } catch (err) {
      const message = u.error(err).message;
      console.error("[createProductionVoicePreview]", message);
      res.status(500).send(error(message));
    }
  },
);
