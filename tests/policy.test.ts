import { test } from "node:test";
import assert from "node:assert/strict";
import { freeModels, redact, rules, safeRelative } from "../src/lib/policy";
import {
  createLogin,
  verifyLogin,
  passwordMatches,
  sameOrigin,
} from "../src/lib/auth";
import type { Model } from "../src/lib/types";
const model: Model = {
  id: "runtime-discovered",
  providerID: "opencode",
  name: "Coding model",
  enabled: true,
  status: "active",
  capabilities: { tools: true, input: ["text"], output: ["text"] },
  cost: [{ input: 0, output: 0, cache: { read: 0, write: 0 } }],
};
test("Free-only denies missing, negative, paid, disabled and other-provider models", () => {
  assert.deepEqual(freeModels([model], false), []);
  assert.equal(freeModels([model], true).length, 1);
  for (const change of [
    { providerID: "other" },
    { enabled: false },
    { status: "deprecated" },
    { cost: [] },
    { cost: [{ input: 0, output: 1, cache: { read: 0, write: 0 } }] },
    { cost: [{ input: -1, output: 0, cache: { read: 0, write: 0 } }] },
    { cost: [{ input: 0, output: 0, cache: { read: 0 } }] },
    {
      cost: [
        ...model.cost,
        { input: 1, output: 0, cache: { read: 0, write: 0 } },
      ],
    },
  ])
    assert.equal(
      freeModels([{ ...model, ...change } as Model], true).length,
      0,
    );
});
test("Plan denies mutation, shell and subagent escalation", () => {
  const policy = rules("plan");
  for (const action of ["edit", "write", "shell", "subagent", "codemode"])
    assert.equal(policy.findLast((p) => p.action === action)?.effect, "deny");
  assert.equal(
    rules("build").findLast((p) => p.action === "shell")?.effect,
    "ask",
  );
});
test("Paths reject traversal, absolute paths and protected configuration", () => {
  assert.equal(
    safeRelative("src/components/App.tsx"),
    "src/components/App.tsx",
  );
  for (const path of [
    "../secret",
    "/etc/passwd",
    "src/../../file",
    "src\\file",
    "src//file",
    ".env",
    ".env.local",
    ".git/config",
    "opencode.json",
    "x/opencode.jsonc",
    "a\u0000b",
  ])
    assert.throws(() => safeRelative(path));
});
test("Debug redaction removes credentials recursively", () => {
  const value = redact(
    {
      authorization: "Basic hidden",
      nested: {
        apiKey: "sensitive",
        message: "token=abc secret=def gsk_1234567890123456 privatepassword",
      },
    },
    ["privatepassword"],
  );
  const s = JSON.stringify(value);
  for (const secret of [
    "hidden",
    "sensitive",
    "abc",
    "def",
    "1234567890123456",
    "privatepassword",
  ])
    assert.ok(!s.includes(secret));
});
test("Signed login rejects tampering, wrong passwords and foreign origins", () => {
  process.env.APP_AUTH_SECRET = "test-only-secret-at-least-32-characters";
  process.env.APP_LOGIN_PASSWORD = "test-only-password";
  process.env.APP_ORIGIN = "https://cinder.example";
  const token = createLogin();
  assert.ok(verifyLogin(token));
  assert.ok(!verifyLogin(token + "x"));
  assert.ok(!verifyLogin("invalid"));
  assert.ok(passwordMatches("test-only-password"));
  assert.ok(!passwordMatches("incorrect"));
  assert.throws(() =>
    sameOrigin(
      new Request("https://cinder.example/api/auth", {
        headers: { origin: "https://evil.example" },
      }),
    ),
  );
  sameOrigin(
    new Request("https://cinder.example/api/auth", {
      headers: { origin: "https://cinder.example" },
    }),
  );
});
