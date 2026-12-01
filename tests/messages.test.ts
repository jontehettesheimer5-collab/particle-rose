import { test } from "node:test";
import assert from "node:assert/strict";
import { appendTextDelta } from "../src/lib/messages";
import type { AgentEvent, Message } from "../src/lib/types";
test("Stream deltas preserve separate text blocks and intervening tool output", () => {
  const messages: Message[] = [
    {
      id: "m",
      type: "assistant",
      time: { created: 1 },
      content: [
        { type: "text", text: "Before" },
        {
          type: "tool",
          id: "t",
          name: "read",
          state: { status: "completed", content: "file output" },
        },
      ],
    },
  ];
  const event: AgentEvent = {
    id: "e",
    type: "session.text.delta",
    created: 2,
    data: { assistantMessageID: "m", ordinal: 2, delta: "After" },
  };
  const result = appendTextDelta(messages, event);
  assert.deepEqual(
    result[0].content?.map((p) => p.text || p.id),
    ["Before", "t", "After"],
  );
  assert.equal(
    appendTextDelta(result, {
      ...event,
      data: { ...event.data, delta: " edit" },
    })[0].content?.[2].text,
    "After edit",
  );
  assert.equal(
    appendTextDelta(messages, {
      ...event,
      data: { ...event.data, ordinal: 1e9 },
    }),
    messages,
  );
});
