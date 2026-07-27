import express from "express";
import path from "path";
import { mkdir, writeFile } from "fs/promises";
import { z } from "zod";
import { success, error } from "@/lib/responseFormat";
import { validateFields } from "@/middleware/middleware";
import u from "@/utils";
import StructuredScriptAdapter from "@/services/localization/dialogue/StructuredScriptAdapter";

const router = express.Router();

export default router.post(
  "/",
  validateFields({
    projectId: z.number(),
    episodeId: z.number(),
    sourceLanguage: z.string().optional(),
  }),
  async (req, res) => {
    try {
      const { projectId, episodeId } = req.body;
      const document = await new StructuredScriptAdapter().extract(
        projectId,
        episodeId,
        req.body.sourceLanguage ?? "zh-CN",
      );
      const outputDirectory = u.getPath([
        "localization",
        String(projectId),
        String(episodeId),
      ]);
      const outputFile = path.join(outputDirectory, "dialogue.json");
      await mkdir(outputDirectory, { recursive: true });
      await writeFile(outputFile, `${JSON.stringify(document, null, 2)}\n`, "utf8");
      res.status(200).send(success({ outputFile, document }));
    } catch (err) {
      const message = u.error(err).message;
      console.error("[exportDialogues]", message);
      res.status(500).send(error(message));
    }
  },
);
