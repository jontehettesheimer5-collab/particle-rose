// Runs as the agent UID, with no gateway secrets in its environment.
import {
  mkdir,
  lstat,
  realpath,
  readdir,
  open,
  unlink,
} from "node:fs/promises";
import { constants } from "node:fs";
import path from "node:path";
const root = await realpath(process.env.WORKSPACE_ROOT);
const [method, relative = "", list = ""] = process.argv.slice(2);
function safe(value) {
  if (
    !value ||
    value.startsWith("/") ||
    value.includes("\\") ||
    value.split("/").some((v) => !v || v === ".." || v === ".") ||
    /[\x00-\x1f]/.test(value)
  )
    throw new Error("Invalid project path.");
  if (
    value
      .split("/")
      .some((v) => [".git", ".opencode", "node_modules"].includes(v)) ||
    /(^|\/)opencode\.jsonc?$/.test(value) ||
    /(^|\/)\.env($|\.)/.test(value)
  )
    throw new Error("Protected project path.");
}
async function target(value, creating = false) {
  safe(value);
  let cursor = root;
  const parts = value.split("/");
  for (let i = 0; i < parts.length; i++) {
    cursor = path.join(cursor, parts[i]);
    try {
      const info = await lstat(cursor);
      if (info.isSymbolicLink())
        throw new Error("Symbolic links are not allowed.");
    } catch (e) {
      if (e.code !== "ENOENT" || !creating) throw e;
      if (i < parts.length - 1) await mkdir(cursor);
    }
  }
  const parent = await realpath(path.dirname(cursor));
  if (parent !== root && !parent.startsWith(root + path.sep))
    throw new Error("Path escaped workspace.");
  return cursor;
}
try {
  if (method === "GET" && list === "1") {
    const folder = relative ? await target(relative) : root;
    const entries = await readdir(folder, { withFileTypes: true });
    const data = entries
      .filter(
        (e) =>
          !e.isSymbolicLink() &&
          ![".git", ".opencode", "node_modules"].includes(e.name) &&
          !e.name.startsWith(".env") &&
          !/^opencode\.jsonc?$/.test(e.name),
      )
      .slice(0, 1000)
      .map((e) => ({
        path: [relative, e.name].filter(Boolean).join("/"),
        type: e.isDirectory() ? "directory" : "file",
      }));
    process.stdout.write(JSON.stringify({ data }));
  } else {
    const file = await target(relative, method === "PUT");
    if (method === "GET") {
      const handle = await open(
        file,
        constants.O_RDONLY | constants.O_NOFOLLOW,
      );
      try {
        const st = await handle.stat();
        if (!st.isFile() || st.size > 2 * 1024 * 1024)
          throw new Error("File exceeds the editor limit.");
        process.stdout.write(await handle.readFile());
      } finally {
        await handle.close();
      }
    } else if (method === "PUT") {
      const chunks = [];
      let size = 0;
      for await (const chunk of process.stdin) {
        size += chunk.length;
        if (size > 2 * 1024 * 1024) throw new Error("Upload exceeds 2 MB.");
        chunks.push(chunk);
      }
      const handle = await open(
        file,
        constants.O_WRONLY |
          constants.O_CREAT |
          constants.O_TRUNC |
          constants.O_NOFOLLOW,
        0o644,
      );
      try {
        await handle.writeFile(Buffer.concat(chunks));
      } finally {
        await handle.close();
      }
      process.stdout.write('{"ok":true}');
    } else if (method === "DELETE") {
      if (!(await lstat(file)).isFile())
        throw new Error("Only individual files can be deleted.");
      await unlink(file);
      process.stdout.write('{"ok":true}');
    } else throw new Error("Method not allowed.");
  }
} catch (e) {
  process.stderr.write(e.message);
  process.exitCode = 1;
}
