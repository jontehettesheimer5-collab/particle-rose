// Actual pinned OpenCode + Next.js integration, never a mocked model/server.
import { spawn } from "node:child_process";
import { mkdir, writeFile, symlink } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import assert from "node:assert/strict";
import path from "node:path";
const dir = path.resolve(".runtime/e2e-" + Date.now());
await mkdir(dir + "/project", { recursive: true });
const token = randomBytes(32).toString("hex"),
  password = randomBytes(16).toString("hex");
const origin = "http://127.0.0.1:4911";
const workerUrl = "http://127.0.0.1:4910";
let cookie = "",
  logs = "";
const children = [];
function start(args, env) {
  const child = spawn(process.execPath, args, {
    env: { ...process.env, ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  children.push(child);
  for (const stream of [child.stdout, child.stderr])
    stream.on("data", (c) => {
      logs = (logs + c).slice(-6000);
    });
  return child;
}
const workerHeaders = {
  authorization: "Basic " + Buffer.from("opencode:" + token).toString("base64"),
};
async function wait(url, headers = {}) {
  for (let i = 0; i < 80; i++) {
    try {
      const r = await fetch(url, { headers });
      if (r.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(
    "Startup timed out: " + url + " " + logs.replaceAll(token, "[redacted]"),
  );
}
async function api(endpoint, method = "GET", body) {
  const r = await fetch(origin + "/api/" + endpoint, {
    method,
    headers: {
      cookie,
      origin,
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { r, data: await r.json() };
}
try {
  start(["worker/server.mjs"], {
    NODE_ENV: "test",
    PORT: "4910",
    WORKSPACE_ROOT: dir + "/project",
    AGENT_STATE_ROOT: dir + "/agent-state",
    CINDER_AGENT_CONFIG: dir + "/opencode.json",
    OPENCODE_BINARY: path.resolve("node_modules/.bin/opencode"),
    CINDER_WORKER_TOKEN: token,
  });
  await wait(workerUrl + "/_cinder/health", workerHeaders);
  start(
    [
      "node_modules/next/dist/bin/next",
      "start",
      "--hostname",
      "127.0.0.1",
      "--port",
      "4911",
    ],
    {
      NODE_ENV: "production",
      APP_AUTH_SECRET: randomBytes(32).toString("hex"),
      APP_LOGIN_PASSWORD: password,
      APP_ORIGIN: origin,
      APP_DATA_DIR: dir + "/metadata",
      OPENCODE_SERVER_URL: workerUrl,
      OPENCODE_SERVER_PASSWORD: token,
      OPENCODE_CONNECTION_KIND: "gateway",
      OPENCODE_PROJECT_DIRECTORY: dir + "/project",
      OPENCODE_FREE_TERMS_VERIFIED: "true",
    },
  );
  await wait(origin + "/api/health");
  assert.equal((await api("sessions")).r.status, 401);
  const login = await api("auth", "POST", { password });
  assert.equal(login.r.status, 200);
  cookie = login.r.headers.get("set-cookie").split(";")[0];
  assert.equal(
    (
      await fetch(origin + "/api/auth", {
        method: "DELETE",
        headers: { cookie, origin: "https://foreign.example" },
      })
    ).status,
    400,
  );
  let models;
  for (let i = 0; i < 12; i++) {
    const res = await api("models?project=workspace");
    assert.equal(res.r.status, 200, JSON.stringify(res.data));
    models = res.data.models;
    if (models.length) break;
    await new Promise((r) => setTimeout(r, 500));
  }
  assert.ok(
    models.length,
    "No eligible free models available: inference is blocked, never replaced with paid models.",
  );
  console.log(
    "PASS real model discovery:",
    models.length,
    "free models; preferred",
    models[0].name,
  );
  const made = await api("sessions", "POST", {
    project: "workspace",
    title: "Real integration test",
    mode: "plan",
    model: models[0].id,
  });
  assert.equal(made.r.status, 201, JSON.stringify(made.data));
  const id = made.data.session.id,
    base = "sessions/" + id;
  assert.equal((await api("sessions/not-owned")).r.status, 404);
  let put = await fetch(origin + "/api/" + base + "/files?path=hello.txt", {
    method: "PUT",
    headers: { cookie, origin },
    body: "real file",
  });
  assert.equal(put.status, 400);
  const switched = await api(base + "/mode", "POST", { mode: "build" });
  assert.equal(switched.r.status, 200, JSON.stringify(switched.data));
  put = await fetch(origin + "/api/" + base + "/files?path=hello.txt", {
    method: "PUT",
    headers: { cookie, origin },
    body: "real file",
  });
  assert.equal(put.status, 200, await put.text());
  const read = await fetch(origin + "/api/" + base + "/files?path=hello.txt", {
    headers: { cookie },
  });
  assert.equal(await read.text(), "real file");
  await writeFile(dir + "/outside.txt", "must not read");
  await symlink(dir + "/outside.txt", dir + "/project/escape");
  assert.equal(
    (
      await fetch(origin + "/api/" + base + "/files?path=escape", {
        headers: { cookie },
      })
    ).status,
    400,
  );
  const form = new FormData();
  form.append("file", new File(['print("hello")'], "hello.py"));
  const upload = await fetch(origin + "/api/" + base + "/upload", {
    method: "POST",
    headers: { cookie, origin },
    body: form,
  });
  assert.equal(upload.status, 200, await upload.text());
  const eventAbort = new AbortController();
  let nativeEvents = "";
  const nativeStream = await fetch(origin + "/api/" + base + "/events", {
    headers: { cookie },
    signal: eventAbort.signal,
  });
  assert.equal(nativeStream.status, 200);
  const nativeReading = (async () => {
    try {
      for await (const chunk of nativeStream.body)
        nativeEvents += new TextDecoder().decode(chunk);
    } catch {}
  })();
  await new Promise((r) => setTimeout(r, 200));
  const shell = await api(base + "/command", "POST", {
    command: "printf CINDER_SHELL_OK",
  });
  assert.equal(shell.r.status, 200, JSON.stringify(shell.data));
  for (let i = 0; i < 20 && !nativeEvents.includes("session.shell.ended"); i++)
    await new Promise((r) => setTimeout(r, 100));
  eventAbort.abort();
  await nativeReading;
  assert.ok(
    nativeEvents.includes("session.shell.started") &&
      nativeEvents.includes("session.shell.ended"),
    "Actual native shell events were not streamed",
  );
  console.log(
    "PASS actual OpenCode shell events over the authenticated SSE proxy",
  );
  let session = await api(base);
  assert.ok(JSON.stringify(session.data.messages).includes("CINDER_SHELL_OK"));
  console.log(
    "PASS login, origin checks, session ownership, plan/build, real file CRUD/upload, symlink rejection and command execution",
  );
  if (process.env.RUN_FREE_MODEL_TEST === "1") {
    const stop = new AbortController();
    let events = "",
      deltas = "";
    const stream = await fetch(origin + "/api/" + base + "/events", {
      headers: { cookie },
      signal: stop.signal,
    });
    assert.equal(stream.status, 200);
    const reading = (async () => {
      try {
        for await (const chunk of stream.body) {
          events += new TextDecoder().decode(chunk);
          for (const line of new TextDecoder().decode(chunk).split("\n"))
            if (line.startsWith("data: ")) {
              try {
                const e = JSON.parse(line.slice(6));
                if (e.type === "session.text.delta") deltas += e.data.delta;
              } catch {}
            }
        }
      } catch {}
    })();
    const sent = await api(base + "/prompt", "POST", {
      text: "Reply with exactly CINDER_OK. Do not call tools.",
      model: models[0].id,
    });
    assert.equal(sent.r.status, 200, JSON.stringify(sent.data));
    let answer = "",
      blocked = "";
    for (let i = 0; i < 100; i++) {
      await new Promise((r) => setTimeout(r, 800));
      session = await api(base);
      const assistant =
        session.data.messages?.filter((m) => m.type === "assistant") || [];
      answer = assistant
        .flatMap((m) =>
          (m.content || []).filter((p) => p.type === "text").map((p) => p.text),
        )
        .join("");
      const transport = assistant.find(
        (m) => m.retry?.error?.type === "provider.transport",
      );
      if (transport) {
        blocked = transport.retry.error.message;
        break;
      }
      if (answer.includes("CINDER_OK") || assistant.some((m) => m.error)) break;
    }
    stop.abort();
    await reading;
    if (blocked) {
      await api(base + "/stop", "POST", {});
      console.log("BLOCKED real inference / text SSE validation:", blocked);
    } else {
      assert.ok(
        answer.includes("CINDER_OK"),
        "Real inference did not complete: " +
          JSON.stringify(session.data.messages).slice(-2500),
      );
      assert.ok(
        events.includes("session.text.delta"),
        "No actual text delta received over SSE",
      );
      console.log(
        "PASS real free-model response and SSE:",
        answer.trim(),
        "; streamed text",
        deltas.trim(),
      );
    }
  } else
    console.log(
      "NOT RUN model inference. RUN_FREE_MODEL_TEST=1 enables one real free-model request.",
    );
  if (process.env.RUN_AGENT_WRITE_TEST === "1") {
    const sent = await api(base + "/prompt", "POST", {
      text: "Create a new file named agent-proof.txt containing exactly CINDER_AGENT_OK followed by a newline. Use the native edit/write tool. Do not execute shell commands or install dependencies. Stop after creating that one file.",
      model: models[0].id,
    });
    assert.equal(sent.r.status, 200, JSON.stringify(sent.data));
    let approved = 0,
      written = false,
      finished = false;
    for (let i = 0; i < 140; i++) {
      await new Promise((r) => setTimeout(r, 700));
      const state = await api(base);
      for (const ask of state.data.permissions) {
        const allowed =
          ["edit", "write", "apply_patch"].includes(ask.action) &&
          ask.resources.every((resource) =>
            resource.includes("agent-proof.txt"),
          );
        await api(base + "/permission", "POST", {
          id: ask.id,
          decision: allowed ? "once" : "reject",
        });
        assert.ok(
          allowed,
          "Unexpected agent action refused: " +
            ask.action +
            " " +
            JSON.stringify(ask.resources),
        );
        assert.ok(++approved <= 5, "Agent exceeded expected approval count");
      }
      const file = await fetch(
        origin + "/api/" + base + "/files?path=agent-proof.txt",
        { headers: { cookie } },
      );
      if (file.ok) written = (await file.text()).trim() === "CINDER_AGENT_OK";
      const time = state.data.info?.time;
      finished = !!time?.idle && time.idle >= time.busy;
      if (written && finished) break;
      const last = state.data.messages
        .filter((m) => m.type === "assistant")
        .at(-1);
      if (last?.error) throw new Error(JSON.stringify(last.error));
    }
    assert.ok(approved > 0, "Expected a real native permission request");
    assert.ok(
      written && finished,
      "Real agent did not finish writing the approved file",
    );
    const changes = await api(base + "/changes");
    assert.ok(
      changes.data.data.some(
        (c) =>
          c.file.endsWith("agent-proof.txt") &&
          c.patch.includes("CINDER_AGENT_OK"),
      ),
      "Expected a real native file diff",
    );
    console.log(
      "PASS real free-model coding task, native one-time permission approval, file creation and actual diff",
    );
  }
  if (process.env.RUN_BROWSER_TEST === "1") {
    const { createRequire } = await import("node:module");
    const require = createRequire(import.meta.url);
    const { chromium } = require("playwright");
    const browser = await chromium.launch({
      headless: true,
      ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
        ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE }
        : {}),
      args: ["--no-sandbox"],
    });
    try {
      const page = await browser.newPage({
        viewport: { width: 1440, height: 1000 },
      });
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto(origin);
      await page.getByLabel("Workspace password").fill(password);
      await page
        .getByRole("button", { name: "Open workspace", exact: true })
        .click();
      await page.getByRole("heading", { name: /What will you/ }).waitFor();
      await page
        .getByRole("option", { name: /DeepSeek/ })
        .waitFor({ state: "attached" });
      await page.screenshot({
        path: ".runtime/cinder-desktop.png",
        fullPage: true,
      });
      await page.getByRole("button", { name: /Real integration test/ }).click();
      await page
        .getByRole("button", { name: "Toggle development workspace" })
        .click();
      await page
        .getByRole("button", { name: "hello.txt", exact: true })
        .click();
      await page.locator(".monaco-editor").first().waitFor();
      await page.waitForTimeout(1000);
      await page.screenshot({
        path: ".runtime/cinder-editor.png",
        fullPage: true,
      });
      await page
        .getByRole("button", { name: "Close workspace", exact: true })
        .click();
      await page
        .getByRole("button", { name: "New coding session", exact: true })
        .click();
      await page
        .getByRole("button", { name: "Collapse sidebar", exact: true })
        .click();
      assert.equal(
        await page.locator(".sidebar").isVisible(),
        false,
        "Collapsed sidebar must be hidden",
      );
      await page.setViewportSize({ width: 390, height: 844 });
      await page.screenshot({
        path: ".runtime/cinder-mobile.png",
        fullPage: true,
      });
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth > innerWidth,
        ),
        false,
        "Mobile horizontal overflow",
      );
      assert.deepEqual(errors, [], "Browser runtime errors");
      console.log(
        "PASS desktop/mobile UI, native session navigation and local Monaco editor",
      );
    } finally {
      await browser.close();
    }
  }
  const ended = await api(base, "DELETE");
  assert.equal(ended.r.status, 200);
  console.log("PASS session deletion");
} catch (e) {
  console.error(e);
  process.exitCode = 1;
} finally {
  for (const child of children.reverse()) child.kill("SIGTERM");
}
