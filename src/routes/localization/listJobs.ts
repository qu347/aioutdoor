/**
 * POST /api/localization/listJobs
 *
 * Lists localization jobs, optionally filtered by project ID.
 */

import express from "express";
import { z } from "zod";
import { success, error } from "@/lib/responseFormat";
import { validateFields } from "@/middleware/middleware";
import { getLocalizationService } from "@/services/LocalizationService";

const router = express.Router();

export default router.post("/", validateFields({ projectId: z.number().optional() }), async (req, res) => {
  try {
    const { projectId } = req.body;

    const service = getLocalizationService();
    const jobs = await service.listJobs(projectId);
    res.status(200).send(success(jobs));
  } catch (err: any) {
    console.error("[listJobs] Error:", err.message);
    res.status(500).send(error(err.message));
  }
});
