import { test } from "node:test";
import assert from "node:assert/strict";
import { diffSides } from "../src/lib/diff";
test("Diff preserves file contents resembling patch headers", () => {
  const patch =
    "--- a/file\n+++ b/file\n@@ -1,2 +1,2 @@\n---old\n+++new\n unchanged";
  assert.deepEqual(diffSides(patch), {
    before: "--old\nunchanged",
    after: "++new\nunchanged",
  });
});
