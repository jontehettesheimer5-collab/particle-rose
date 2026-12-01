"use client";
import dynamic from "next/dynamic";
import { diffSides } from "@/lib/diff";
const DiffEditor = dynamic(
  () => import("@monaco-editor/react").then((m) => m.DiffEditor),
  { ssr: false },
);
export type Change = {
  file: string;
  patch: string;
  additions: number;
  deletions: number;
  status: string;
  more?: boolean;
};
export function Diff({ change, theme }: { change: Change; theme: string }) {
  const { before, after } = diffSides(change.patch);
  return (
    <div className="diff-view">
      <div className="file-toolbar">
        <span>{change.file}</span>
        <span className="diff-count">
          +{change.additions} −{change.deletions}
        </span>
      </div>
      {change.more && (
        <p className="small-note">OpenCode returned a partial diff.</p>
      )}
      <DiffEditor
        height="350px"
        theme={theme === "dark" ? "vs-dark" : "light"}
        original={before}
        modified={after}
        options={{
          readOnly: true,
          renderSideBySide: true,
          minimap: { enabled: false },
          fontSize: 12,
          scrollBeyondLastLine: false,
          automaticLayout: true,
        }}
      />
    </div>
  );
}
