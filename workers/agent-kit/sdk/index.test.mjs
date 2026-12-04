import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { after, test } from "node:test";
import { fixtureTransport } from "./fixture.mjs";
import { runSdk, sdkHarnesses } from "./index.mjs";

const catalog = { tools: ["get_rive_layer"] };
const before = new Map(
  [
    "TIMMY_KIT_BASE_URL",
    "TIMMY_KIT_ORCAROUTER_BASE_URL",
    "OPENAI_ORG_ID",
    "OPENAI_PROJECT_ID",
  ].map((k) => [k, process.env[k]]),
);
after(() => {
  for (const [key, value] of before) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

for (const harness of sdkHarnesses) {
  test(harness + " fixture uses its native agent and tool return", async () => {
    const result = await runSdk(harness, {
      case: "rive",
      model: "fixture",
      catalog,
    });
    assert.equal(result.mode, "fixture");
    assert.equal(result.toolCalls, 1);
    assert.match(result.output, /get_rive_layer/);
  });
  test(
    harness +
      " local HTTP sends exactly one catalog read and a follow-up result",
    async (t) => {
      const answer = fixtureTransport();
      const seen = [];
      const server = createServer(async (req, res) => {
        try {
          const body = [];
          for await (const chunk of req) body.push(chunk);
          seen.push({
            url: req.url,
            headers: req.headers,
            body: JSON.parse(Buffer.concat(body)),
          });
          const response = await answer(
            new Request("http://127.0.0.1" + req.url, {
              method: "POST",
              body: Buffer.concat(body),
            }),
          );
          res.writeHead(response.status, Object.fromEntries(response.headers));
          res.end(await response.text());
        } catch (error) {
          res.writeHead(400);
          res.end(error.message);
        }
      });
      server.listen(0, "127.0.0.1");
      await once(server, "listening");
      t.after(() => {
        server.closeAllConnections();
        return new Promise((resolve) => server.close(resolve));
      });
      process.env[
        harness === "orcarouter"
          ? "TIMMY_KIT_ORCAROUTER_BASE_URL"
          : "TIMMY_KIT_BASE_URL"
      ] = "http://127.0.0.1:" + server.address().port + "/v1";
      process.env.OPENAI_ORG_ID = "private-id-marker";
      process.env.OPENAI_PROJECT_ID = "private-project-marker";
      const result = await runSdk(harness, {
        case: "rive",
        model: "test-model",
        catalog,
      });
      assert.equal(result.mode, "provider");
      assert.equal(result.toolCalls, 1);
      assert.match(result.output, /get_rive_layer/);
      assert.equal(seen.length, 2);
      for (const [turn, request] of seen.entries()) {
        assert.equal(
          request.url,
          harness === "openrouter" ? "/v1/responses" : "/v1/chat/completions",
        );
        if (harness === "openai" && turn === 0)
          assert.equal(request.body.tool_choice, "required");
        assert.equal(request.headers.authorization, "Bearer local");
        assert.equal(request.headers["openai-organization"], undefined);
        assert.equal(request.headers["openai-project"], undefined);
        assert.deepEqual(
          (request.body.tools ?? []).map(
            (tool) => tool.function?.name ?? tool.name,
          ),
          harness === "openai" && turn === 1 ? [] : ["read_case_catalog"],
        );
      }
    },
  );
}

test("provider URL must be operator-configured loopback", async () => {
  process.env.TIMMY_KIT_BASE_URL = "https://example.org/v1";
  await assert.rejects(
    runSdk("vercel", { case: "studio", model: "local", catalog }),
    /loopback/,
  );
  delete process.env.TIMMY_KIT_ORCAROUTER_BASE_URL;
  await assert.rejects(
    runSdk("orcarouter", { case: "studio", model: "local", catalog }),
    /TIMMY_KIT_ORCAROUTER/,
  );
});
test("cancellation aborts before dispatch", async () => {
  const abort = AbortSignal.abort(new Error("cancelled"));
  for (const name of sdkHarnesses)
    await assert.rejects(
      runSdk(
        name,
        { case: "studio", model: "fixture", catalog },
        { signal: abort },
      ),
      /cancelled/,
    );
});
