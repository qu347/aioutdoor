import express from "express";
import { error, success } from "@/lib/responseFormat";
import ProductionVoiceCatalogService from "@/services/localization/tts/ProductionVoiceCatalogService";
import u from "@/utils";

const router = express.Router();

export default router.get("/", async (_req, res) => {
  try {
    const catalog = await new ProductionVoiceCatalogService().list("en-US");
    res.status(200).send(success(catalog));
  } catch (err) {
    const message = u.error(err).message;
    console.error("[listProductionVoices]", message);
    res.status(500).send(error(message));
  }
});
