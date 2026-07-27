import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import AzureStructuredTtsProvider, {
  buildSsml,
  type AzureFetch,
  type AzureStructuredTtsConfig,
} from "./AzureStructuredTtsProvider";
import { StructuredTtsError } from "./StructuredTtsProvider";

function config(
  overrides: Partial<AzureStructuredTtsConfig> = {},
): AzureStructuredTtsConfig {
  return {
    key: "test-key",
    region: "eastus",
    endpoint: "https://eastus.tts.speech.microsoft.com",
    timeoutMs: 100,
    maxRetries: 0,
    ...overrides,
  };
}

const englishVoice = {
  DisplayName: "Test Voice",
  LocalName: "Test Voice",
  ShortName: "en-US-TestNeural",
  Gender: "Female",
  Locale: "en-US",
  SampleRateHertz: "48000",
  StyleList: ["angry", "cheerful"],
};

function request(voiceId = "en-US-TestNeural") {
  return {
    dialogueId: "dialogue-1",
    text: "A real preview line.",
    targetLanguage: "en-US" as const,
    voiceId,
    style: null,
    speakingRate: null,
    pitch: null,
  };
}

test("Azure catalog maps live metadata and leaves production approval false", async () => {
  const provider = new AzureStructuredTtsProvider(
    config(),
    async () =>
      new Response(JSON.stringify([englishVoice]), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
  );
  const voices = await provider.listVoices("en-US");
  assert.equal(voices.length, 1);
  assert.equal(voices[0].voiceId, "en-US-TestNeural");
  assert.equal(voices[0].genderMetadata, "female");
  assert.deepEqual(voices[0].supportedStyles, ["angry", "cheerful"]);
  assert.equal(voices[0].productionApproved, false);
  assert.equal(voices[0].outputFormat.sampleRate, 48000);
});

test("Azure synthesis rejects a missing voiceId explicitly", async () => {
  const provider = new AzureStructuredTtsProvider(
    config(),
    async () => new Response(JSON.stringify([englishVoice])),
  );
  await assert.rejects(
    provider.synthesize(request("en-US-MissingNeural"), "missing.wav"),
    (error: unknown) =>
      error instanceof StructuredTtsError &&
      error.code === "VOICE_NOT_FOUND",
  );
});

test("Azure synthesis rejects a voice with the wrong locale", async () => {
  const provider = new AzureStructuredTtsProvider(
    config(),
    async () =>
      new Response(
        JSON.stringify([
          {
            ...englishVoice,
            ShortName: "zh-CN-TestNeural",
            Locale: "zh-CN",
          },
        ]),
      ),
  );
  await assert.rejects(
    provider.synthesize(request("zh-CN-TestNeural"), "wrong-locale.wav"),
    (error: unknown) =>
      error instanceof StructuredTtsError &&
      error.code === "VOICE_LOCALE_MISMATCH",
  );
});

test("Provider errors redact the Azure key", async () => {
  const secret = "super-secret-key-value";
  const provider = new AzureStructuredTtsProvider(
    config({ key: secret }),
    async () => new Response(`invalid credential ${secret}`, { status: 401 }),
  );
  await assert.rejects(provider.listVoices("en-US"), (error: unknown) => {
    assert.ok(error instanceof Error);
    assert.equal(error.message.includes(secret), false);
    assert.match(error.message, /\[REDACTED\]/u);
    return true;
  });
});

test("429 uses bounded retry and backoff", async () => {
  let calls = 0;
  const delays: number[] = [];
  const provider = new AzureStructuredTtsProvider(
    config({ maxRetries: 2 }),
    async () => {
      calls += 1;
      return calls < 3
        ? new Response("rate limited", { status: 429 })
        : new Response(JSON.stringify([englishVoice]), { status: 200 });
    },
    async (milliseconds) => {
      delays.push(milliseconds);
    },
  );
  const voices = await provider.listVoices("en-US");
  assert.equal(voices.length, 1);
  assert.equal(calls, 3);
  assert.deepEqual(delays, [500, 1000]);
});

test("Provider timeout remains diagnosable", async () => {
  const fetcher: AzureFetch = async (_input, init) =>
    new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => {
        const error = new Error("aborted");
        error.name = "AbortError";
        reject(error);
      });
    });
  const provider = new AzureStructuredTtsProvider(
    config({ timeoutMs: 5 }),
    fetcher,
  );
  await assert.rejects(provider.listVoices("en-US"), (error: unknown) => {
    assert.ok(error instanceof StructuredTtsError);
    assert.equal(error.code, "PROVIDER_TIMEOUT");
    assert.match(error.message, /timed out/iu);
    return true;
  });
});

test("Azure requests PCM WAV and emits en-US per-line SSML parameters", async () => {
  let outputFormatHeader: string | null = null;
  let synthesisBody = "";
  const fetcher: AzureFetch = async (input, init) => {
    if (String(input).endsWith("/voices/list")) {
      return new Response(JSON.stringify([englishVoice]));
    }
    outputFormatHeader = new Headers(init?.headers).get(
      "X-Microsoft-OutputFormat",
    );
    synthesisBody = String(init?.body);
    return new Response(Buffer.alloc(64, 1), { status: 200 });
  };
  const provider = new AzureStructuredTtsProvider(config(), fetcher);
  const directory = await mkdtemp(path.join(os.tmpdir(), "azure-tts-test-"));
  const output = path.join(directory, "preview.wav");
  await provider.synthesize(
    {
      ...request(),
      text: 'Use <safe> & "escaped" text.',
      style: "cheerful",
      speakingRate: 1.1,
      pitch: -2,
    },
    output,
  );
  assert.equal(outputFormatHeader, "riff-48khz-16bit-mono-pcm");
  assert.match(synthesisBody, /xml:lang="en-US"/u);
  assert.match(synthesisBody, /style="cheerful"/u);
  assert.match(synthesisBody, /rate="\+10%"/u);
  assert.match(synthesisBody, /pitch="-2st"/u);
  assert.match(synthesisBody, /Use &lt;safe&gt; &amp;/u);
  assert.equal((await readFile(output)).length, 64);
});

test("SSML builder rejects unsupported styles", () => {
  assert.throws(
    () => buildSsml({ ...request(), style: "sad" }, ["cheerful"]),
    (error: unknown) =>
      error instanceof StructuredTtsError &&
      error.code === "STYLE_UNSUPPORTED",
  );
});
