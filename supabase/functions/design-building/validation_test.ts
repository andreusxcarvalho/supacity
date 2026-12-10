import { handleRequest } from "./index.ts";
import { isDesign, parseGeneratedBuilding, parsePrompt } from "./validation.ts";

function assert(condition: unknown, message = "Assertion failed"): asserts condition {
  if (!condition) throw new Error(message);
}

const design = {
  kind: "shop", color: "#edb4b6", roofColor: "#4c8284", accentColor: "#d9b56a",
  floors: 2, roof: "pitched", decoration: "garden", sign: "DAYDREAM BOOKS",
};

Deno.test("validates the complete building contract", () => {
  assert(isDesign(design));
  assert(parseGeneratedBuilding({ name: "Daydream Books", design })?.name === "Daydream Books");
  assert(!isDesign({ ...design, floors: 1.5 }));
  assert(!isDesign({ ...design, floors: 6 }));
  assert(!isDesign({ ...design, color: "red" }));
  assert(!isDesign({ ...design, roof: "script" }));
  assert(!isDesign({ ...design, script: "alert(1)" }));
  assert(!isDesign({ ...design, sign: "x".repeat(19) }));
  assert(!isDesign({ ...design, sign: "bad\nline" }));
  assert(!isDesign(null));
  assert(!parseGeneratedBuilding({ name: "", design }));
  assert(!parseGeneratedBuilding({ name: "x".repeat(61), design }));
});

Deno.test("prompt length uses characters and rejects missing, excessive or null-byte input", () => {
  assert(parsePrompt("  a garden house  ") === "a garden house");
  assert(parsePrompt("🌷".repeat(300)) !== null);
  assert(parsePrompt("🌷".repeat(301)) === null);
  assert(parsePrompt("ab") === null);
  assert(parsePrompt("a\u0000house") === null);
  assert(parsePrompt({ prompt: "a house" }) === null);
});

Deno.test("preflight allows authenticated browser requests", async () => {
  const response = await handleRequest(new Request("http://localhost/design-building", { method: "OPTIONS" }));
  assert(response.status === 204);
  assert(response.headers.get("Access-Control-Allow-Headers")?.includes("authorization"));
});

Deno.test("rejects anonymous and invalid-method requests before any upstream call", async () => {
  const post = await handleRequest(new Request("http://localhost/design-building", { method: "POST", body: '{"prompt":"a house"}' }));
  assert(post.status === 401);
  const get = await handleRequest(new Request("http://localhost/design-building"));
  assert(get.status === 405);
});

const user = {
  id: "72388ea8-2c2b-4f42-8e6b-4b8a36bd38ed", aud: "authenticated", role: "authenticated",
  created_at: "2026-12-10T00:00:00Z", app_metadata: {}, user_metadata: {}, is_anonymous: true,
};
const upstreamJson = (value: unknown, status = 200) => new Response(JSON.stringify(value), {
  status, headers: { "Content-Type": "application/json" },
});
const designRequest = () => new Request("http://localhost/design-building", {
  method: "POST", headers: { Authorization: "Bearer test-user-token", "Content-Type": "application/json" },
  body: JSON.stringify({ prompt: "A cozy bookshop with a garden" }),
});

async function withUpstreams(mock: typeof fetch, test: () => Promise<void>) {
  const originalFetch = globalThis.fetch;
  Deno.env.set("SUPABASE_URL", "https://test-project.supabase.co");
  Deno.env.set("SUPABASE_ANON_KEY", "test-public-key");
  Deno.env.set("OPENAI_API_KEY", "test-openai-key");
  globalThis.fetch = mock;
  try { await test(); }
  finally {
    globalThis.fetch = originalFetch;
    Deno.env.delete("SUPABASE_URL");
    Deno.env.delete("SUPABASE_ANON_KEY");
    Deno.env.delete("OPENAI_API_KEY");
  }
}

Deno.test("invalid user token never reaches the database or OpenAI", async () => {
  let calls = 0;
  await withUpstreams((input) => {
    calls++;
    assert(String(input).endsWith("/auth/v1/user"));
    return Promise.resolve(upstreamJson({ code: "bad_jwt", message: "Invalid JWT" }, 401));
  }, async () => {
    assert((await handleRequest(designRequest())).status === 401);
    assert(calls === 1);
  });
});

Deno.test("database quota denial prevents the paid request", async () => {
  let calls = 0;
  await withUpstreams((input, init) => {
    calls++;
    const url = String(input);
    if (url.endsWith("/auth/v1/user")) return Promise.resolve(upstreamJson(user));
    assert(url.endsWith("/rest/v1/rpc/record_design_request"));
    assert(new Headers(init?.headers).get("Authorization") === "Bearer test-user-token");
    return Promise.resolve(upstreamJson({ code: "P0001", message: "Your AI design limit is 8 per hour." }, 400));
  }, async () => {
    assert((await handleRequest(designRequest())).status === 429);
    assert(calls === 2);
  });
});

Deno.test("verified caller receives only validated structured output after quota reservation", async () => {
  const calls: string[] = [];
  await withUpstreams((input, init) => {
    const url = String(input);
    calls.push(url);
    if (url.endsWith("/auth/v1/user")) return Promise.resolve(upstreamJson(user));
    if (url.endsWith("/rest/v1/rpc/record_design_request")) return Promise.resolve(upstreamJson(null));
    assert(url === "https://api.openai.com/v1/chat/completions");
    assert(calls.length === 3, "Quota must be reserved before OpenAI is called");
    const payload = JSON.parse(String(init?.body));
    assert(payload.response_format.type === "json_schema" && payload.response_format.json_schema.strict === true);
    return Promise.resolve(upstreamJson({ choices: [{ finish_reason: "stop", message: {
      content: JSON.stringify({ name: "Daydream Books", design }),
    } }] }));
  }, async () => {
    const response = await handleRequest(designRequest());
    assert(response.status === 200);
    const body = await response.json();
    assert(body.source === "ai" && body.name === "Daydream Books" && isDesign(body.design));
  });
});

Deno.test("an invalid upstream design is never returned to the browser", async () => {
  await withUpstreams((input) => {
    const url = String(input);
    if (url.endsWith("/auth/v1/user")) return Promise.resolve(upstreamJson(user));
    if (url.endsWith("/rest/v1/rpc/record_design_request")) return Promise.resolve(upstreamJson(null));
    return Promise.resolve(upstreamJson({ choices: [{ finish_reason: "stop", message: {
      content: JSON.stringify({ name: "Bad design", design: { ...design, floors: 50 } }),
    } }] }));
  }, async () => {
    const response = await handleRequest(designRequest());
    assert(response.status === 503);
    assert(!(await response.json()).design);
  });
});
