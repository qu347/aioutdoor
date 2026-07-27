/**
 * GET /api/localization/getJob
 *
 * Retrieves the current status of a localization job.
 * For active jobs, polls the Python API for the latest status.
 */

import express from "express";
import { z } from "zod";
import { success, error } from "@/lib/responseFormat";
import { validateFields } from "@/middleware/middleware";
import { getLocalizationService } from "@/services/LocalizationService";

const router = express.Router();

export default router.post("/", validateFields({ jobId: z.string().min(1) }), async (req, res) => {
  try {
    const { jobId } = req.body;
    const service = getLocalizationService();
    const job = await service.getJob(jobId);
    res.status(200).send(success(job));
  } catch (err: any) {
    console.error("[getJob] Error:", err.message);
    res.status(500).send(error(err.message));
  }
});
