import path from "path";
import { mkdir, writeFile } from "fs/promises";
import u from "@/utils";
import StructuredScriptAdapter from "@/services/localization/dialogue/StructuredScriptAdapter";
import StructuredDialogueTranslationService from "@/services/localization/dialogue/StructuredDialogueTranslationService";
import StructuredDialogueSrtService from "@/services/localization/dialogue/StructuredDialogueSrtService";

function argument(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function requiredNumberArgument(name: string): number {
  const raw = argument(name);
  const value = raw === undefined ? Number.NaN : Number(raw);
  if (!Number.isFinite(value)) {
    throw new Error(`Missing or invalid --${name}`);
  }
  return value;
}

async function main() {
  // Bootstrap the normal ToonFlow utils entry before any lazy service imports.
  void u;
  const projectId = requiredNumberArgument("project");
  const episodeId = requiredNumberArgument("episode");
  const outputFile = path.resolve(argument("output") ?? "dialogue.json");
  const shouldTranslate = process.argv.includes("--translate");
  const targetLanguage = argument("target-language") ?? "en-US";

  const document = await new StructuredScriptAdapter().extract(
    projectId,
    episodeId,
  );
  await mkdir(path.dirname(outputFile), { recursive: true });
  await writeFile(outputFile, `${JSON.stringify(document, null, 2)}\n`, "utf8");
  console.log(JSON.stringify({ outputFile, coverage: document.coverage }, null, 2));

  if (shouldTranslate) {
    const translated =
      await new StructuredDialogueTranslationService().translate(
        document,
        targetLanguage,
      );
    const translationFile = path.join(
      path.dirname(outputFile),
      "dialogue.en.json",
    );
    const srtFile = path.join(path.dirname(outputFile), "dialogue.en.srt");
    const srtMetadataFile = path.join(
      path.dirname(outputFile),
      "dialogue.en.srt.metadata.json",
    );
    const subtitle = new StructuredDialogueSrtService().generate(translated);
    await Promise.all([
      writeFile(
        translationFile,
        `${JSON.stringify(translated, null, 2)}\n`,
        "utf8",
      ),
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
    console.log(
      JSON.stringify(
        { translationFile, srtFile, srtMetadataFile },
        null,
        2,
      ),
    );
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    const { db, dbReady } = await import("@/utils/db");
    await dbReady;
    await db.destroy();
  });
