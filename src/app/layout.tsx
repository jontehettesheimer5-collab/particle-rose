import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = {
  title: "32e4 code — a focused coding workspace",
  description:
    "A private coding workspace powered by the real OpenCode agent. Plan, build and review with verified free models.",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}
