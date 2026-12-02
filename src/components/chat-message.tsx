"use client";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeHighlight from "rehype-highlight";
import { Terminal, ChevronDown, Flame } from "lucide-react";
import type { Message, ContentPart } from "@/lib/types";
function text(value: unknown) {
  return typeof value === "string" ? value : JSON.stringify(value, null, 2);
}
function Tool({ part }: { part: ContentPart }) {
  return (
    <details className="tool">
      <summary>
        <Terminal size={14} />
        <strong>{part.name || "Agent tool"}</strong>
        <span>{part.state?.status || "running"}</span>
        <ChevronDown size={13} />
      </summary>
      <div className="tool-detail">
        {part.state?.input !== undefined && <pre>{text(part.state.input)}</pre>}
        {part.state?.content !== undefined && (
          <pre>{text(part.state.content)}</pre>
        )}
        {part.state?.error && (
          <pre className="error-text">{part.state.error}</pre>
        )}
      </div>
    </details>
  );
}
function usage(value: unknown) {
  const v = value as { input?: number; output?: number };
  const format = new Intl.NumberFormat(undefined, { notation: "compact" });
  return typeof v?.input === "number" && typeof v?.output === "number"
    ? format.format(v.input) +
        " input · " +
        format.format(v.output) +
        " output tokens"
    : "";
}
export function ChatMessage({ message }: { message: Message }) {
  if (!["user", "assistant", "shell"].includes(message.type)) return null;
  return (
    <article className={"chat-message " + message.type}>
      <div className="message-author">
        {message.type === "user" ? (
          <span className="you-avatar">Y</span>
        ) : (
          <Flame size={18} />
        )}
        <strong>
          {message.type === "user"
            ? "You"
            : message.type === "shell"
              ? "Terminal"
              : "32e4 code"}
        </strong>
        <time>
          {new Date(message.time.created).toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
          })}
        </time>
      </div>
      {message.text && (
        <div className="markdown">
          <Markdown
            remarkPlugins={[remarkGfm]}
            rehypePlugins={[rehypeHighlight]}
          >
            {message.text}
          </Markdown>
        </div>
      )}
      {message.content?.map((part, i) =>
        part.type === "text" ? (
          <div key={i} className="markdown">
            <Markdown
              remarkPlugins={[remarkGfm]}
              rehypePlugins={[rehypeHighlight]}
            >
              {part.text || ""}
            </Markdown>
          </div>
        ) : part.type === "tool" ? (
          <Tool key={part.id || i} part={part} />
        ) : part.type === "reasoning" ? (
          <details key={i} className="reasoning">
            <summary>Reasoning</summary>
            <p>{part.text}</p>
          </details>
        ) : null,
      )}
      {message.type === "shell" && (
        <pre className="terminal-output">
          $ {message.command}
          {"\n"}
          {message.output?.output}
        </pre>
      )}
      {!!message.error && (
        <pre className="error-box">{text(message.error)}</pre>
      )}
      {message.retry && (
        <div className="error-box">
          OpenCode retry {message.retry.attempt}: {message.retry.error.message}
        </div>
      )}
      {!!message.tokens && (
        <small className="usage">{usage(message.tokens)}</small>
      )}
    </article>
  );
}
