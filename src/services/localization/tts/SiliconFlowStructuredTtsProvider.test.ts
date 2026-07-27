import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import SiliconFlowStructuredTtsProvider, {
  SILICONFLOW_DEFAULT_MODEL,
  type SiliconFlowFetch,
  type SiliconFlowStructuredTtsConfig,
} from "./SiliconFlowStructuredTtsProvider";
import { StructuredTtsError } from "./StructuredTtsProvider";

function config(
  overrides: Partial<SiliconFlowStructuredTtsConfig> = {},
): SiliconFlowStructuredTtsConfig {
  return {
    apiKey: "test-secret",
    baseUrl: "https://api.siliconflow.cn/v1",
    timeoutMs: 100,
    maxRetries: 0,
    ...overrides,
  };
}

function request() {
  return {
    dialogueId: "dialogue-1",
    text: "Lin Han waited three years. Tonight, the reckoning begins!",
    targetLanguage: "en-US" as const,
    voiceId: `${SILICONFLOW_DEFAULT_MODEL}:alex`,
    style: "Speak with restrained determination.",
    speakingRate: 1,
    pitch: null,
    model: SILICONFLOW_DEFAULT_MODEL,
    gain: 0,
    responseFormat: "wav" as const,
    sampleRate: 44100,
    stream: false,
  };
}

test("preset catalog exposes eight unapproved voices for real preview validation", async () => {
  const provider = new SiliconFlowStructuredTtsProvider(
    config({ apiKey: "" }),
  );
  const voices = await provider.listVoices("en-US");
  assert.equal(voices.length, 8);
  assert.equal(voices.filter((item) => item.genderMetadata === "male").length, 4);
  assert.equal(
    voices.filter((item) => item.genderMetadata === "female").length,
    4,
  );
  assert.ok(voices.every((item) => item.productionApproved === false));
  assert.ok(voices.every((item) => item.source === "provider-preset"));
  assert.ok(
    voices.every(
      (item) =>
        item.localeCapability === "needs-real-preview-validation",
    ),
  );
});

test("synthesis sends the structured contract and keeps the key out of artifacts", async () => {
  let authorization = "";
  let body: Record<string, unknown> = {};
  const provider = new SiliconFlowStructuredTtsProvider(
    config(),
    async (input, init) => {
      assert.equal(
        String(input),
        "https://api.siliconflow.cn/v1/audio/speech",
      );
      authorization = new Headers(init?.headers).get("Authorization") ?? "";
      body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return new Response(Buffer.alloc(64, 1), {
        status: 200,
        headers: { "x-siliconcloud-trace-id": "trace-123" },
      });
    },
  );
  const directory = await mkdtemp(
    path.join(os.tmpdir(), "siliconflow-tts-test-"),
  );
  const output = path.join(directory, "raw.wav");
  const artifact = await provider.synthesize(request(), output);
  assert.equal(authorization, "Bearer test-secret");
  assert.equal(body.model, SILICONFLOW_DEFAULT_MODEL);
  assert.equal(body.voice, `${SILICONFLOW_DEFAULT_MODEL}:alex`);
  assert.equal(body.response_format, "wav");
  assert.equal(body.sample_rate, 44100);
  assert.equal(body.speed, 1);
  assert.equal(body.gain, 0);
  assert.equal(body.stream, false);
  assert.match(String(body.input), /<\|endofprompt\|>/u);
  assert.equal(artifact.traceId, "trace-123");
  assert.equal(JSON.stringify(artifact).includes("test-secret"), false);
  assert.equal((await readFile(output)).length, 64);
});

test("401, 402, and 403 remain distinct and redact the API key", async () => {
  for (const [status, code] of [
    [401, "PROVIDER_AUTHENTICATION_FAILED"],
    [402, "PROVIDER_QUOTA_EXHAUSTED"],
    [403, "PROVIDER_FORBIDDEN"],
  ] as const) {
    const provider = new SiliconFlowStructuredTtsProvider(
      config(),
      async () =>
        new Response(`credential test-secret rejected`, { status }),
    );
    await assert.rejects(
      provider.synthesize(request(), "unused.wav"),
      (error: unknown) => {
        assert.ok(error instanceof StructuredTtsError);
        assert.equal(error.code, code);
        assert.equal(error.message.includes("test-secret"), false);
        assert.match(error.message, /\[REDACTED\]/u);
        return true;
      },
    );
  }
});

test("429 uses bounded exponential backoff", async () => {
  let calls = 0;
  const delays: number[] = [];
  const provider = new SiliconFlowStructuredTtsProvider(
    config({ maxRetries: 2 }),
    async () => {
      calls += 1;
      return new Response("rate limited", { status: 429 });
    },
    async (milliseconds) => {
      delays.push(milliseconds);
    },
  );
  await assert.rejects(
    provider.synthesize(request(), "unused.wav"),
    (error: unknown) =>
      error instanceof StructuredTtsError &&
      error.code === "PROVIDER_RATE_LIMITED",
  );
  assert.equal(calls, 3);
  assert.deepEqual(delays, [500, 1000]);
});

test("5xx retries are finite", async () => {
  let calls = 0;
  const provider = new SiliconFlowStructuredTtsProvider(
    config({ maxRetries: 1 }),
    async () => {
      calls += 1;
      return new Response("unavailable", { status: 503 });
    },
    async () => undefined,
  );
  await assert.rejects(
    provider.synthesize(request(), "unused.wav"),
    (error: unknown) =>
      error instanceof StructuredTtsError &&
      error.code === "PROVIDER_REQUEST_FAILED" &&
      error.retryable,
  );
  assert.equal(calls, 2);
});

test("timeout aborts with a diagnosable error", async () => {
  const fetcher: SiliconFlowFetch = async (_input, init) =>
    new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => {
        const error = new Error("aborted");
        error.name = "AbortError";
        reject(error);
      });
    });
  const provider = new SiliconFlowStructuredTtsProvider(
    config({ timeoutMs: 5 }),
    fetcher,
  );
  await assert.rejects(
    provider.synthesize(request(), "unused.wav"),
    (error: unknown) =>
      error instanceof StructuredTtsError &&
      error.code === "PROVIDER_TIMEOUT",
  );
});

test("empty English text and unknown preset voice fail before network access", async () => {
  let calls = 0;
  const provider = new SiliconFlowStructuredTtsProvider(
    config(),
    async () => {
      calls += 1;
      return new Response();
    },
  );
  await assert.rejects(
    provider.synthesize({ ...request(), text: " " }, "unused.wav"),
    (error: unknown) =>
      error instanceof StructuredTtsError &&
      error.code === "INVALID_PARAMETER",
  );
  await assert.rejects(
    provider.synthesize(
      { ...request(), voiceId: `${SILICONFLOW_DEFAULT_MODEL}:missing` },
      "unused.wav",
    ),
    (error: unknown) =>
      error instanceof StructuredTtsError &&
      error.code === "VOICE_NOT_FOUND",
  );
  assert.equal(calls, 0);
});
