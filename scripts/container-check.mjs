// Executed inside the disposable CI containers; no inference calls or paid keys.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const web = process.env.CINDER_CHECK_SERVICE === "web";
const url = web ? "http://127.0.0.1:3000" : "http://127.0.0.1:4097";
const headers = web
  ? {}
  : {
      authorization:
        "Basic " +
        Buffer.from("opencode:" + process.env.CINDER_WORKER_TOKEN).toString(
          "base64",
        ),
    };
async function request(endpoint, method = "GET", body) {
  const r = await fetch(url + endpoint, {
    method,
    headers: {
      ...headers,
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  assert.ok(r.ok, endpoint + " returned " + r.status);
  return r.status === 204 ? null : await r.json();
}
async function wait() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(url + (web ? "/api/health" : "/_cinder/health"), {
        headers,
      });
      if (r.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("Container did not become ready.");
}
await wait();
if (web) {
  const status = await readFile("/proc/1/status", "utf8");
  assert.match(
    status,
    /Uid:\s+1001\s+1001/,
    "Frontend must run under UID 1001 after volume initialization",
  );
  const login = await fetch(url + "/api/auth", {
    method: "POST",
    headers: {
      origin: process.env.APP_ORIGIN,
      "content-type": "application/json",
    },
    body: JSON.stringify({ password: process.env.APP_LOGIN_PASSWORD }),
  });
  assert.equal(login.status, 200);
  const cookie = login.headers.get("set-cookie").split(";")[0];
  const result = await fetch(url + "/api/projects", { headers: { cookie } });
  assert.equal(result.status, 200);
  console.log(
    "PASS production frontend UID, mounted SQLite volume and authenticated API",
  );
} else {
  if (process.env.CINDER_CHECK_PHASE === "after-restart") {
    const file = await fetch(url + "/_cinder/files?path=container-check.txt", {
      headers,
    });
    assert.equal(await file.text(), "persistent-project-file");
    console.log("PASS project volume persists across worker restart");
  } else {
    const file = await fetch(url + "/_cinder/files?path=container-check.txt", {
      method: "PUT",
      headers,
      body: "persistent-project-file",
    });
    assert.equal(file.status, 200);
    let models = [];
    for (let i = 0; i < 20 && !models.length; i++) {
      models = (await request("/api/model")).data.filter(
        (m) =>
          m.providerID === "opencode" &&
          m.enabled &&
          m.cost.length &&
          m.cost.every((c) =>
            [c.input, c.output, c.cache.read, c.cache.write].every(
              (v) => v === 0,
            ),
          ),
      );
      if (!models.length) await new Promise((r) => setTimeout(r, 500));
    }
    assert.ok(
      models.length,
      "No free catalog entry available in production worker",
    );
    const session = (
      await request("/api/session", "POST", {
        title: "Container isolation smoke check",
        agent: "build",
        model: { id: models[0].id, providerID: models[0].providerID },
        location: { directory: process.env.WORKSPACE_ROOT || "/workspace" },
      })
    ).data;
    await request("/api/session/" + session.id + "/shell", "POST", {
      command:
        'id -u; test -z "$CINDER_WORKER_TOKEN" && test -z "$APP_AUTH_SECRET" && test ! -r /proc/1/environ && printf CINDER_ISOLATION_OK',
    });
    let output = "";
    for (let i = 0; i < 30; i++) {
      const messages = (
        await request("/api/session/" + session.id + "/message")
      ).data;
      output = messages
        .filter((m) => m.type === "shell")
        .map((m) => m.output?.output || "")
        .join("");
      if (output.includes("CINDER_ISOLATION_OK")) break;
      await new Promise((r) => setTimeout(r, 200));
    }
    assert.match(output, /1001/);
    assert.match(
      output,
      /CINDER_ISOLATION_OK/,
      "Agent must not receive gateway/app secrets or read root gateway environment",
    );
    await request("/api/session/" + session.id, "DELETE");
    console.log(
      "PASS production worker file helper, real unprivileged shell, root credential separation and free model discovery",
    );
  }
}
