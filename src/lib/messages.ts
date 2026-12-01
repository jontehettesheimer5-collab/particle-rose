import type { AgentEvent, ContentPart, Message } from "./types";
// OpenCode ordinals index all content parts, including intervening tool calls.
export function appendTextDelta(
  messages: Message[],
  event: AgentEvent,
): Message[] {
  const { assistantMessageID, ordinal, delta } = event.data;
  if (
    typeof assistantMessageID !== "string" ||
    typeof ordinal !== "number" ||
    !Number.isInteger(ordinal) ||
    ordinal < 0 ||
    ordinal > 2048 ||
    typeof delta !== "string"
  )
    return messages;
  const existing = messages.find((m) => m.id === assistantMessageID);
  const message = existing || {
    id: assistantMessageID,
    type: "assistant",
    content: [],
    time: { created: event.created },
  };
  const content: ContentPart[] = Array.from(
    { length: Math.max(message.content?.length || 0, ordinal + 1) },
    (_, i) => message.content?.[i] || { type: "pending" },
  );
  content[ordinal] = {
    type: "text",
    text:
      (content[ordinal].type === "text" ? content[ordinal].text || "" : "") +
      delta,
  };
  const updated = { ...message, content };
  return existing
    ? messages.map((m) => (m.id === assistantMessageID ? updated : m))
    : [...messages, updated];
}
