import express from "express";
import { success, error } from "@/lib/responseFormat";
import u from "@/utils";
import VoiceCatalogService from "@/services/localization/voice/VoiceCatalogService";

const router = express.Router();

export default router.get("/", async (_req, res) => {
  try {
    const catalog = await new VoiceCatalogService().list("en-US");
    res.status(200).send(success(catalog));
  } catch (err) {
    const message = u.error(err).message;
    console.error("[listVoices]", message);
    res.status(500).send(error(message));
  }
});
