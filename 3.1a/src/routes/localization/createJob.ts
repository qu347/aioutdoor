/**
 * POST /api/localization/createJob
 *
 * Creates a new localization job for translating a generated MP4 video
 * into a target language using VideoLingo.
 */

import express from "express";
import { z } from "zod";
import { success, error } from "@/lib/responseFormat";
import { validateFields } from "@/middleware/middleware";
import { getLocalizationService } from "@/services/LocalizationService";

const router = express.Router();

// Input validation schema
const createJobSchema = {
  projectId: z.number(),
  inputVideo: z.string(),
  sourceLanguage: z.string().default("zh-CN"),
  targetLanguage: z.string(),
  enableSubtitle: z.boolean().default(true),
  enableDubbing: z.boolean().default(false),
  config: z.record(z.string(), z.unknown()).optional(),
};

export default router.post(
  "/",
  validateFields(createJobSchema),
  async (req, res) => {
    try {
      const service = getLocalizationService();
      const job = await service.createJob({
        ...req.body,
        sourceLanguage: req.body.sourceLanguage ?? "zh-CN",
        enableSubtitle: req.body.enableSubtitle ?? true,
        enableDubbing: req.body.enableDubbing ?? false,
      });
      res.status(200).send(success(job));
    } catch (err: any) {
      console.error("[createJob] Error:", err.message);
      res.status(500).send(error(err.message));
    }
  },
);
