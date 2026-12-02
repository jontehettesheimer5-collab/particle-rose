"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { loader } from "@monaco-editor/react";
import {
  Flame,
  Plus,
  PanelLeft,
  Search,
  FolderOpen,
  Settings2,
  ChevronDown,
  ChevronRight,
  Paperclip,
  Send,
  Square,
  PanelRight,
  Code2,
  Files,
  Monitor,
  Terminal,
  GitCompareArrows,
  RefreshCw,
  Check,
  LockKeyhole,
  Sun,
  Moon,
  Maximize2,
  Minimize2,
  File,
  Trash2,
  Save,
  ArrowLeft,
  ShieldCheck,
  LoaderCircle,
  AlertTriangle,
  LogOut,
  SlidersHorizontal,
  Bug,
  X,
  ExternalLink,
} from "lucide-react";
import { Button } from "./ui/button";
import { Dialog } from "./ui/dialog";
import { appendTextDelta } from "@/lib/messages";
import { ChatMessage } from "./chat-message";
import { Diff, type Change } from "./file-diff";
import type {
  AgentEvent,
  Message,
  Model,
  Permission,
  Session,
} from "@/lib/types";
import "highlight.js/styles/github-dark.css";
const Editor = dynamic(() => import("@monaco-editor/react"), { ssr: false });
type PublicProject = {
  id: string;
  name: string;
  previewUrl?: string;
  termsVerified: boolean;
};
type Entry = { path: string; type: "file" | "directory" };
type Modal = "settings" | "models" | "projects" | "debug" | "file" | "";
async function api(url: string, options: RequestInit = {}) {
  const r = await fetch("/api/" + url, {
    ...options,
    headers: {
      ...(typeof options.body === "string"
        ? { "Content-Type": "application/json" }
        : {}),
      ...options.headers,
    },
    cache: "no-store",
  });
  const data = await r.json();
  if (!r.ok) throw new Error(data.error || "Request failed.");
  return data;
}
function sendJson(url: string, body: unknown) {
  return api(url, { method: "POST", body: JSON.stringify(body) });
}
function text(value: unknown) {
  return typeof value === "string" ? value : JSON.stringify(value, null, 2);
}
export default function Workspace() {
  const [auth, setAuth] = useState<boolean | null>(null),
    [password, setPassword] = useState(""),
    [loginError, setLoginError] = useState("");
  const [projects, setProjects] = useState<PublicProject[]>([]),
    [project, setProject] = useState(""),
    [sessions, setSessions] = useState<Session[]>([]),
    [session, setSession] = useState<Session | null>(null),
    [messages, setMessages] = useState<Message[]>([]);
  const [models, setModels] = useState<Model[]>([]),
    [model, setModel] = useState(""),
    [limitation, setLimitation] = useState(""),
    [modelsChecked, setModelsChecked] = useState<number>(),
    [connected, setConnected] = useState(false),
    [streamConnected, setStreamConnected] = useState(false);
  const [mode, setMode] = useState<"plan" | "build">("plan"),
    [prompt, setPrompt] = useState(""),
    [sending, setSending] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [permissions, setPermissions] = useState<Permission[]>([]),
    [events, setEvents] = useState<AgentEvent[]>([]);
  const [sidebar, setSidebar] = useState(true),
    [search, setSearch] = useState(""),
    [searching, setSearching] = useState(false),
    [modal, setModal] = useState<Modal>(""),
    [theme, setTheme] = useState("dark"),
    [panel, setPanel] = useState(false),
    [panelTab, setPanelTab] = useState("files"),
    [panelWidth, setPanelWidth] = useState(460),
    [fullscreen, setFullscreen] = useState(false);
  const [directory, setDirectory] = useState(""),
    [entries, setEntries] = useState<Entry[]>([]),
    [file, setFile] = useState(""),
    [source, setSource] = useState(""),
    [saved, setSaved] = useState(""),
    [newPath, setNewPath] = useState(""),
    [changes, setChanges] = useState<Change[]>([]),
    [attachments, setAttachments] = useState<{ path: string; name: string }[]>(
      [],
    ),
    [debug, setDebug] = useState<any[]>([]),
    [command, setCommand] = useState(""),
    [confirmCommand, setConfirmCommand] = useState(false),
    [confirmDelete, setConfirmDelete] = useState(false),
    [previewSize, setPreviewSize] = useState("100%");
  const active = useRef<string | null>(null),
    bottom = useRef<HTMLDivElement>(null),
    uploadRef = useRef<HTMLInputElement>(null),
    requestLock = useRef(false),
    modelRef = useRef("");
  active.current = session?.id || null;
  modelRef.current = model;
  const currentProject = projects.find((p) => p.id === project);
  const sessionUrl = session
    ? "sessions/" + encodeURIComponent(session.id)
    : "";
  const fail = useCallback(
    (e: unknown) => setError(e instanceof Error ? e.message : String(e)),
    [],
  );
  const loadSessions = useCallback(async () => {
    const r = await api("sessions");
    setSessions(r.sessions);
  }, []);
  const loadModels = useCallback(
    async (id = project) => {
      if (!id) return;
      try {
        const [r] = await Promise.all([
          api("models?project=" + encodeURIComponent(id)),
          api("connection?project=" + encodeURIComponent(id)),
        ]);
        setModels(r.models);
        setLimitation(r.limitation);
        setModelsChecked(r.checkedAt);
        setConnected(true);
        if (!r.models.some((m: Model) => m.id === modelRef.current))
          setModel(r.models[0]?.id || "");
      } catch (e) {
        setModels([]);
        setModel("");
        setConnected(false);
        fail(e);
      }
    },
    [project, fail],
  );
  const refreshSession = useCallback(async (id: string) => {
    const r = await api("sessions/" + encodeURIComponent(id));
    if (active.current !== id) return;
    setMessages(r.messages);
    setPermissions(r.permissions);
    const t = r.info?.time;
    setBusy(!!t?.busy && (!t.idle || t.busy > t.idle));
    return r;
  }, []);
  const listFiles = useCallback(
    async (path = directory) => {
      if (!session) return;
      const r = await api(
        sessionUrl + "/files?list=1&path=" + encodeURIComponent(path),
      );
      setEntries(r.data);
      setDirectory(path);
    },
    [session, sessionUrl, directory],
  );
  const loadChanges = useCallback(async () => {
    if (!session) return;
    const r = await api(sessionUrl + "/changes");
    setChanges(r.data);
  }, [session, sessionUrl]);
  useEffect(() => {
    if (innerWidth < 800) setSidebar(false);
    loader.config({ paths: { vs: "/monaco/vs" } });
    const stored = localStorage.getItem("cinder-theme");
    if (stored === "light") setTheme("light");
    api("auth")
      .then(() => setAuth(true))
      .catch(() => setAuth(false));
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("cinder-theme", theme);
  }, [theme]);
  useEffect(() => {
    if (!auth) return;
    api("projects")
      .then((r) => {
        setProjects(r.projects);
        setProject(r.projects[0]?.id || "");
      })
      .catch(fail);
    loadSessions().catch(fail);
  }, [auth, fail, loadSessions]);
  useEffect(() => {
    if (!project) return;
    loadModels(project);
    const interval = setInterval(
      () => loadModels(project),
      models.length ? 300000 : 15000,
    );
    return () => clearInterval(interval);
  }, [project, loadModels, models.length]);
  useEffect(() => {
    if (!session) return;
    setMode(session.mode);
    setMessages([]);
    setEvents([]);
    setPermissions([]);
    setEntries([]);
    setDirectory("");
    setFile("");
    setAttachments([]);
    refreshSession(session.id).catch(fail);
    const id = session.id;
    const es = new EventSource(
      "/api/sessions/" + encodeURIComponent(id) + "/events",
    );
    es.addEventListener("ready", () => {
      setStreamConnected(true);
      refreshSession(id).catch(fail);
    });
    es.onmessage = (e) => {
      if (active.current !== id) return;
      const event = JSON.parse(e.data) as AgentEvent;
      setEvents((all) => [...all.slice(-199), event]);
      if (event.type === "session.text.delta") {
        setMessages((all) => appendTextDelta(all, event));
        setBusy(true);
      } else if (event.type === "session.execution.started") setBusy(true);
      else if (
        /session\.(execution\.(succeeded|failed|interrupted)|idle)/.test(
          event.type,
        )
      ) {
        setBusy(false);
        refreshSession(id).catch(fail);
      } else if (
        event.type === "permission.asked" ||
        event.type === "permission.replied" ||
        event.type.startsWith("session.tool.") ||
        event.type === "session.step.ended"
      ) {
        refreshSession(id).catch(fail);
      }
      if (event.type === "session.execution.failed")
        setError(text(event.data.error));
    };
    es.addEventListener("stream-error", () => {
      setStreamConnected(false);
      refreshSession(id).catch(fail);
    });
    es.onerror = () => {
      setStreamConnected(false);
      refreshSession(id).catch(() => {});
    };
    const recover = setInterval(() => refreshSession(id).catch(() => {}), 5000);
    return () => {
      es.close();
      clearInterval(recover);
      setStreamConnected(false);
    };
  }, [session?.id, refreshSession, fail]);
  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, permissions.length]);
  useEffect(() => {
    if (panel && session) {
      listFiles("").catch(fail);
      loadChanges().catch(fail);
    }
  }, [panel, session?.id]);
  useEffect(() => {
    if (modal === "debug")
      api("debug")
        .then((r) => setDebug(r.entries))
        .catch(fail);
  }, [modal, fail]);
  async function login(e: React.FormEvent) {
    e.preventDefault();
    setSending(true);
    setLoginError("");
    try {
      await sendJson("auth", { password });
      setPassword("");
      setAuth(true);
    } catch (e) {
      setLoginError(e instanceof Error ? e.message : String(e));
    } finally {
      setSending(false);
    }
  }
  function fresh() {
    if (sending) return;
    setSession(null);
    setBusy(false);
    setMessages([]);
    setError("");
    setPermissions([]);
    setEvents([]);
    setAttachments([]);
    if (innerWidth < 800) setSidebar(false);
  }
  async function pickSession(s: Session) {
    if (sending) return;
    setProject(s.project_id);
    setSession(s);
    setError("");
    if (innerWidth < 800) setSidebar(false);
  }
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (requestLock.current || !prompt.trim() || !model || !project) return;
    requestLock.current = true;
    setSending(true);
    setError("");
    try {
      let s = session;
      if (!s) {
        const r = await sendJson("sessions", {
          project,
          title: prompt.slice(0, 80),
          mode,
          model,
        });
        s = r.session as Session;
        active.current = s.id;
        setSession(s);
        await loadSessions();
      }
      await sendJson("sessions/" + s.id + "/prompt", {
        text: prompt,
        model,
        attachments: attachments.map((a) => a.path),
      });
      setPrompt("");
      setAttachments([]);
      setBusy(true);
      await refreshSession(s.id);
    } catch (e) {
      fail(e);
    } finally {
      setSending(false);
      requestLock.current = false;
    }
  }
  async function switchMode(next: "plan" | "build") {
    if (next === mode) return;
    setError("");
    try {
      if (session) {
        await sendJson(sessionUrl + "/mode", { mode: next });
        setSession({ ...session, mode: next });
        await loadSessions();
      }
      setMode(next);
    } catch (e) {
      fail(e);
    }
  }
  async function permission(id: string, decision: "once" | "reject") {
    setSending(true);
    try {
      await sendJson(sessionUrl + "/permission", { id, decision });
      await refreshSession(session!.id);
    } catch (e) {
      fail(e);
    } finally {
      setSending(false);
    }
  }
  async function openFile(path: string) {
    try {
      const r = await fetch(
        "/api/" + sessionUrl + "/files?path=" + encodeURIComponent(path),
      );
      if (!r.ok) {
        const e = await r.json();
        throw new Error(e.error);
      }
      const value = await r.text();
      setFile(path);
      setSource(value);
      setSaved(value);
      setPanelTab("code");
    } catch (e) {
      fail(e);
    }
  }
  async function saveFile() {
    if (!file) return;
    try {
      const r = await fetch(
        "/api/" + sessionUrl + "/files?path=" + encodeURIComponent(file),
        {
          method: "PUT",
          body: source,
          headers: { "Content-Type": "text/plain" },
        },
      );
      if (!r.ok) throw new Error((await r.json()).error);
      setSaved(source);
      await listFiles();
    } catch (e) {
      fail(e);
    }
  }
  async function createFile(e: React.FormEvent) {
    e.preventDefault();
    try {
      const r = await fetch(
        "/api/" + sessionUrl + "/files?path=" + encodeURIComponent(newPath),
        { method: "PUT", body: "", headers: { "Content-Type": "text/plain" } },
      );
      if (!r.ok) throw new Error((await r.json()).error);
      await openFile(newPath);
      setModal("");
      setNewPath("");
      await listFiles();
    } catch (e) {
      fail(e);
    }
  }
  async function deleteFile() {
    try {
      await api(sessionUrl + "/files?path=" + encodeURIComponent(file), {
        method: "DELETE",
      });
      setFile("");
      setSource("");
      setSaved("");
      await listFiles();
      setConfirmDelete(false);
      setPanelTab("files");
    } catch (e) {
      fail(e);
    }
  }
  async function attach(file?: globalThis.File) {
    if (!file) return;
    if (!model) {
      setError("Connect an available free model before attaching files.");
      return;
    }
    setSending(true);
    try {
      let target = session;
      if (!target) {
        const created = await sendJson("sessions", {
          project,
          title: file.name.slice(0, 80),
          mode,
          model,
        });
        target = created.session as Session;
        active.current = target.id;
        setSession(target);
        await loadSessions();
      }
      const form = new FormData();
      form.append("file", file);
      const r = await api("sessions/" + target.id + "/upload", {
        method: "POST",
        body: form,
      });
      setAttachments((all) => [...all, r].slice(-8));
      if (panel) await listFiles();
    } catch (e) {
      fail(e);
    } finally {
      setSending(false);
    }
  }
  async function runCommand() {
    try {
      await sendJson(sessionUrl + "/command", { command });
      setCommand("");
      setConfirmCommand(false);
      await refreshSession(session!.id);
    } catch (e) {
      fail(e);
    }
  }
  function resize(e: React.PointerEvent) {
    e.currentTarget.setPointerCapture(e.pointerId);
    const move = (event: PointerEvent) =>
      setPanelWidth(
        Math.min(innerWidth * 0.75, Math.max(320, innerWidth - event.clientX)),
      );
    const end = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
  }
  if (auth === null)
    return (
      <div className="boot">
        <Flame />
        <span>Opening 32e4 code…</span>
      </div>
    );
  if (!auth)
    return (
      <main className="login-page">
        <div className="login-brand">
          <Flame size={28} />
          <strong>32e4 code</strong>
        </div>
        <form onSubmit={login} className="login-card">
          <span className="eyebrow">YOUR PRIVATE CODING WORKSPACE</span>
          <h1>
            A place to build
            <br />
            what comes next.
          </h1>
          <p>Sign in to your single-user OpenCode workspace.</p>
          <label htmlFor="password">Workspace password</label>
          <input
            id="password"
            type="password"
            required
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          {loginError && (
            <div className="error-box" role="alert">
              {loginError}
            </div>
          )}
          <Button disabled={sending}>
            {sending ? "Signing in…" : "Open workspace"}
          </Button>
          <small>Credentials are configured by the deployment owner.</small>
        </form>
        <span className="login-footer">
          <LockKeyhole size={13} /> Private by default · Powered by OpenCode
        </span>
      </main>
    );
  const terminalMessages = messages.flatMap((m) =>
    m.type === "shell"
      ? [m]
      : m.content
          ?.filter(
            (p) =>
              p.type === "tool" && /shell|bash|terminal/i.test(p.name || ""),
          )
          .map((p, i) => ({
            id: m.id + i,
            type: "shell",
            command: text(p.state?.input),
            output: {
              output: text(
                p.state?.content || p.state?.error || p.state?.status,
              ),
            },
            time: m.time,
          })) || [],
  );
  return (
    <div className={"app-shell " + (!sidebar ? "sidebar-hidden" : "")}>
      {sidebar && (
        <div className="mobile-shade" onClick={() => setSidebar(false)} />
      )}
      <aside className="sidebar">
        <div className="brand">
          <Flame size={25} />
          <strong>32e4 code</strong>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Collapse sidebar"
            onClick={() => setSidebar(false)}
          >
            <PanelLeft size={17} />
          </Button>
        </div>
        <Button variant="secondary" className="new-session" onClick={fresh}>
          <Plus size={16} />
          New coding session
        </Button>
        <div className="sidebar-actions">
          <button onClick={() => setModal("projects")}>
            <FolderOpen size={16} />
            Projects<span>{projects.length}</span>
          </button>
          <button onClick={() => setSearching(!searching)}>
            <Search size={16} />
            Search conversations
          </button>
        </div>
        {searching && (
          <input
            className="session-search"
            aria-label="Search conversations"
            placeholder="Search recent sessions…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        )}
        <div className="recent-label">Recent sessions</div>
        <div className="session-list">
          {sessions
            .filter((s) => s.title.toLowerCase().includes(search.toLowerCase()))
            .map((s) => (
              <button
                key={s.id}
                className={session?.id === s.id ? "active" : ""}
                onClick={() => pickSession(s)}
              >
                <span>{s.title}</span>
                <small>
                  {projects.find((p) => p.id === s.project_id)?.name}
                </small>
              </button>
            ))}
          {!sessions.length && <p>Your sessions will appear here.</p>}
        </div>
        <div className="sidebar-footer">
          <button onClick={() => setModal("models")}>
            <SlidersHorizontal size={16} />
            Model management
          </button>
          <button onClick={() => setModal("settings")}>
            <Settings2 size={16} />
            Settings
          </button>
          <div className="server-state">
            <span className={connected ? "status-dot online" : "status-dot"} />
            <div>
              <strong>
                {connected ? "OpenCode connected" : "Server not connected"}
              </strong>
              <small>
                {currentProject?.name || "Configure a project worker"}
              </small>
            </div>
            <button
              aria-label="Refresh server connection"
              onClick={() => loadModels()}
            >
              <RefreshCw size={13} />
            </button>
          </div>
          <div className="owner-row">
            <span className="owner-avatar">Y</span>
            <span>
              Personal workspace<small>Single-user deployment</small>
            </span>
            <button
              aria-label="Sign out"
              onClick={async () => {
                await api("auth", { method: "DELETE" });
                setAuth(false);
              }}
            >
              <LogOut size={15} />
            </button>
          </div>
        </div>
      </aside>
      <div className="workspace-main">
        <header className="topbar">
          <div>
            {!sidebar && (
              <Button
                variant="ghost"
                size="icon"
                aria-label="Open sidebar"
                onClick={() => setSidebar(true)}
              >
                <PanelLeft size={19} />
              </Button>
            )}
            <span
              className="project-crumb"
              onClick={() => setModal("projects")}
            >
              <FolderOpen size={14} />
              {currentProject?.name || "No project"}
              <ChevronDown size={12} />
            </span>
            <span className="crumb-divider">/</span>
            <span className="session-title">
              {session?.title || "New session"}
            </span>
          </div>
          <div>
            {session && (
              <Button
                variant="ghost"
                size="icon"
                aria-label="Delete session"
                onClick={async () => {
                  if (
                    !confirm(
                      "Delete this conversation? Project files will remain.",
                    )
                  )
                    return;
                  try {
                    await api(sessionUrl, { method: "DELETE" });
                    fresh();
                    await loadSessions();
                  } catch (e) {
                    fail(e);
                  }
                }}
              >
                <Trash2 size={15} />
              </Button>
            )}
            <span className="free-pill">
              <ShieldCheck size={12} />
              Free only
            </span>
            <Button
              variant={panel ? "secondary" : "ghost"}
              size="icon"
              aria-label="Toggle development workspace"
              onClick={() => setPanel(!panel)}
            >
              <PanelRight size={18} />
            </Button>
          </div>
        </header>
        <div className="work-area">
          <section className="conversation">
            <div className="conversation-scroll">
              {!session ? (
                <div className="welcome">
                  <div className="welcome-logo">
                    <Flame size={39} strokeWidth={1.3} />
                  </div>
                  <span className="eyebrow">
                    THINK IT THROUGH. BUILD IT WELL.
                  </span>
                  <h1>
                    What will you
                    <br />
                    <em>bring to life?</em>
                  </h1>
                  <p>
                    A focused space for your next idea.
                    <br />
                    Explore a plan, then let OpenCode work with you.
                  </p>
                  <div className="starter-grid">
                    {[
                      [
                        "Build something new",
                        "Help me plan and build a new web application.",
                      ],
                      [
                        "Understand a codebase",
                        "Read the project and explain its architecture.",
                      ],
                      [
                        "Find a better approach",
                        "Review the project and suggest a refactoring plan.",
                      ],
                    ].map(([label, value]) => (
                      <button key={label} onClick={() => setPrompt(value)}>
                        <Code2 size={16} />
                        <span>{label}</span>
                        <Plus size={13} />
                      </button>
                    ))}
                  </div>
                  {!projects.length && (
                    <div className="configuration-note">
                      <AlertTriangle size={17} />
                      <div>
                        <strong>Connect your OpenCode server</strong>
                        <p>
                          Configure the private server URL and project worker in
                          your deployment variables. Open Settings for the setup
                          steps.
                        </p>
                        <button onClick={() => setModal("settings")}>
                          View connection setup
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="transcript">
                  {messages.map((m) => (
                    <ChatMessage key={m.id} message={m} />
                  ))}
                  {busy && (
                    <div className="live-state">
                      <LoaderCircle size={14} className="spin" />
                      <span>
                        {permissions.length
                          ? "Waiting for your approval"
                          : events.at(-1)?.type === "session.retry.scheduled"
                            ? "OpenCode scheduled a retry"
                            : "OpenCode is working"}
                      </span>
                      <span
                        className={
                          streamConnected
                            ? "stream-badge"
                            : "stream-badge offline"
                        }
                      >
                        {streamConnected ? "Live stream" : "Reconnecting"}
                      </span>
                    </div>
                  )}
                  <div ref={bottom} />
                </div>
              )}
            </div>
            <div className="prompt-area">
              {error && (
                <div className="error-box" role="alert">
                  <span>{error}</span>
                  <button
                    aria-label="Dismiss error"
                    onClick={() => setError("")}
                  >
                    <X size={15} />
                  </button>
                </div>
              )}
              {limitation && (
                <div className="model-limitation">
                  <AlertTriangle size={14} />
                  <span>{limitation}</span>
                  <button onClick={() => loadModels()}>Refresh</button>
                </div>
              )}
              {attachments.length > 0 && (
                <div className="attachments">
                  {attachments.map((a) => (
                    <span key={a.path}>
                      <File size={13} />
                      {a.name}
                      <button
                        aria-label={"Remove " + a.name}
                        onClick={() =>
                          setAttachments((all) =>
                            all.filter((x) => x.path !== a.path),
                          )
                        }
                      >
                        <X size={12} />
                      </button>
                    </span>
                  ))}
                </div>
              )}
              <form onSubmit={submit} className="prompt-box">
                <textarea
                  aria-label="Coding prompt"
                  placeholder={
                    mode === "plan"
                      ? "Describe what you’d like to explore…"
                      : "What would you like to build?"
                  }
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                      e.preventDefault();
                      submit(e);
                    }
                  }}
                  rows={3}
                />
                <div className="prompt-toolbar">
                  <div className="prompt-tools">
                    <Button
                      variant="ghost"
                      size="icon"
                      type="button"
                      aria-label="Attach a file"
                      disabled={sending || mode === "plan"}
                      onClick={() => uploadRef.current?.click()}
                    >
                      <Paperclip size={17} />
                    </Button>
                    <div className="mode-switch">
                      <button
                        type="button"
                        className={mode === "plan" ? "selected" : ""}
                        onClick={() => switchMode("plan")}
                      >
                        Plan
                      </button>
                      <button
                        type="button"
                        className={mode === "build" ? "selected" : ""}
                        onClick={() => switchMode("build")}
                      >
                        Build
                      </button>
                    </div>
                    <label className="model-select">
                      <select
                        aria-label="Free model"
                        value={model}
                        onChange={(e) => setModel(e.target.value)}
                        disabled={!models.length || busy}
                      >
                        {!models.length && (
                          <option value="">No free model available</option>
                        )}
                        {models.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name}
                          </option>
                        ))}
                      </select>
                      <ChevronDown size={12} />
                    </label>
                  </div>
                  {busy ? (
                    <Button
                      variant="secondary"
                      size="icon"
                      type="button"
                      aria-label="Stop generation"
                      onClick={() =>
                        sendJson(sessionUrl + "/stop", {})
                          .then(() => {
                            setBusy(false);
                            return refreshSession(session!.id);
                          })
                          .catch(fail)
                      }
                    >
                      <Square size={15} />
                    </Button>
                  ) : (
                    <Button
                      size="icon"
                      type="submit"
                      aria-label="Send prompt"
                      disabled={sending || !model || !prompt.trim()}
                    >
                      {sending ? (
                        <LoaderCircle className="spin" size={17} />
                      ) : (
                        <Send size={17} />
                      )}
                    </Button>
                  )}
                </div>
              </form>
              <div className="prompt-footer">
                <span>
                  <LockKeyhole size={11} />{" "}
                  {mode === "plan"
                    ? "Plan mode · Files stay read-only"
                    : "Build mode · Changes require approval"}
                </span>
                <span>⌘ Enter to send</span>
              </div>
            </div>
          </section>
          {panel && (
            <>
              <div className="panel-resizer" onPointerDown={resize} />
              <aside
                className={
                  "development-panel " + (fullscreen ? "fullscreen" : "")
                }
                style={{ width: fullscreen ? undefined : panelWidth }}
              >
                <div className="panel-heading">
                  <span>Development workspace</span>
                  <div>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="Toggle fullscreen workspace"
                      onClick={() => setFullscreen(!fullscreen)}
                    >
                      {fullscreen ? (
                        <Minimize2 size={15} />
                      ) : (
                        <Maximize2 size={15} />
                      )}
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="Close workspace"
                      onClick={() => {
                        setPanel(false);
                        setFullscreen(false);
                      }}
                    >
                      <X size={16} />
                    </Button>
                  </div>
                </div>
                <div className="workspace-tabs">
                  {[
                    ["files", Files],
                    ["code", Code2],
                    ["preview", Monitor],
                    ["terminal", Terminal],
                    ["changes", GitCompareArrows],
                  ].map(([name, Icon]) => {
                    const I = Icon as typeof Files;
                    return (
                      <button
                        key={String(name)}
                        className={panelTab === name ? "active" : ""}
                        onClick={() => {
                          setPanelTab(String(name));
                          if (name === "changes") loadChanges().catch(fail);
                        }}
                      >
                        <I size={14} />
                        {String(name)}
                      </button>
                    );
                  })}
                </div>
                <div className="panel-body">
                  {!session ? (
                    <div className="panel-empty">
                      <FolderOpen size={28} />
                      <h3>Your project, in focus</h3>
                      <p>
                        Start a session to explore files, review changes and
                        follow commands.
                      </p>
                    </div>
                  ) : (
                    <>
                      {panelTab === "files" && (
                        <>
                          <div className="file-toolbar">
                            <button
                              onClick={() =>
                                listFiles(
                                  directory.split("/").slice(0, -1).join("/"),
                                ).catch(fail)
                              }
                            >
                              <ArrowLeft size={13} />
                            </button>
                            <span>{directory || "Project root"}</span>
                            <button
                              aria-label="Refresh files"
                              onClick={() => listFiles().catch(fail)}
                            >
                              <RefreshCw size={14} />
                            </button>
                            <button
                              aria-label="Create file"
                              disabled={mode === "plan"}
                              onClick={() => {
                                setNewPath(directory ? directory + "/" : "");
                                setModal("file");
                              }}
                            >
                              <Plus size={15} />
                            </button>
                          </div>
                          <div className="file-tree">
                            {entries.map((e) => (
                              <button
                                key={e.path}
                                onClick={() =>
                                  e.type === "directory"
                                    ? listFiles(e.path).catch(fail)
                                    : openFile(e.path)
                                }
                              >
                                {e.type === "directory" ? (
                                  <FolderOpen size={16} />
                                ) : (
                                  <File size={16} />
                                )}
                                <span>{e.path.split("/").at(-1)}</span>
                                {e.type === "directory" && (
                                  <ChevronRight size={13} />
                                )}
                              </button>
                            ))}
                            {!entries.length && (
                              <p className="small-note">
                                This directory is empty.
                              </p>
                            )}
                          </div>
                        </>
                      )}
                      {panelTab === "code" &&
                        (file ? (
                          <>
                            <div className="file-toolbar">
                              <span>
                                {file}
                                {source !== saved ? " •" : ""}
                              </span>
                              <button
                                aria-label="Delete file"
                                disabled={mode === "plan"}
                                onClick={() => setConfirmDelete(true)}
                              >
                                <Trash2 size={14} />
                              </button>
                              <Button
                                variant="secondary"
                                size="sm"
                                disabled={mode === "plan" || source === saved}
                                onClick={saveFile}
                              >
                                <Save size={13} />
                                Save
                              </Button>
                            </div>
                            <Editor
                              height="100%"
                              path={file}
                              theme={theme === "dark" ? "vs-dark" : "light"}
                              value={source}
                              onChange={(v) => setSource(v || "")}
                              options={{
                                fontSize: 13,
                                minimap: { enabled: false },
                                automaticLayout: true,
                                readOnly: mode === "plan",
                                scrollBeyondLastLine: false,
                                padding: { top: 15 },
                                wordWrap: "on",
                              }}
                            />
                          </>
                        ) : (
                          <div className="panel-empty">
                            <Code2 size={27} />
                            <p>Choose a file in the Files tab.</p>
                          </div>
                        ))}
                      {panelTab === "changes" && (
                        <div className="changes-list">
                          {changes.length ? (
                            changes.map((c) => (
                              <Diff key={c.file} change={c} theme={theme} />
                            ))
                          ) : (
                            <div className="panel-empty">
                              <GitCompareArrows size={28} />
                              <p>
                                OpenCode has reported no file changes for this
                                turn.
                              </p>
                            </div>
                          )}
                        </div>
                      )}
                      {panelTab === "terminal" && (
                        <div className="terminal-panel">
                          <div className="terminal-feed">
                            {terminalMessages.map((m) => (
                              <pre key={m.id}>
                                $ {m.command}
                                {"\n"}
                                {m.output?.output}
                              </pre>
                            ))}
                            {!terminalMessages.length && (
                              <p>Approved command output appears here.</p>
                            )}
                          </div>
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              setConfirmCommand(true);
                            }}
                            className="terminal-input"
                          >
                            <span>$</span>
                            <input
                              aria-label="Development command"
                              placeholder="npm test"
                              value={command}
                              onChange={(e) => setCommand(e.target.value)}
                              disabled={mode === "plan"}
                            />
                            <Button
                              size="sm"
                              variant="secondary"
                              disabled={mode === "plan" || !command.trim()}
                            >
                              Review
                            </Button>
                          </form>
                        </div>
                      )}
                      {panelTab === "preview" && (
                        <div className="preview-panel">
                          <div className="file-toolbar">
                            <span>Application preview</span>
                            <select
                              aria-label="Preview size"
                              value={previewSize}
                              onChange={(e) => setPreviewSize(e.target.value)}
                            >
                              <option value="100%">Responsive</option>
                              <option value="390px">Mobile</option>
                              <option value="768px">Tablet</option>
                            </select>
                          </div>
                          {currentProject?.previewUrl &&
                          new URL(currentProject.previewUrl).origin !==
                            location.origin ? (
                            <div className="preview-frame">
                              <iframe
                                title="Isolated application preview"
                                src={currentProject.previewUrl}
                                sandbox="allow-scripts allow-same-origin"
                                referrerPolicy="no-referrer"
                                style={{ width: previewSize }}
                              />
                            </div>
                          ) : file.endsWith(".html") ? (
                            <iframe
                              title="HTML file preview"
                              sandbox="allow-scripts"
                              srcDoc={source}
                              className="html-preview"
                            />
                          ) : (
                            <div className="panel-empty">
                              <Monitor size={28} />
                              <h3>Connect a preview origin</h3>
                              <p>
                                Set PROJECT_PREVIEW_URL to your app’s separate
                                preview deployment, or open an HTML file to
                                preview it here. Authentication is never
                                forwarded.
                              </p>
                            </div>
                          )}
                        </div>
                      )}
                    </>
                  )}
                </div>
              </aside>
            </>
          )}
        </div>
      </div>
      <input
        hidden
        ref={uploadRef}
        type="file"
        onChange={(e) => {
          attach(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <Dialog
        open={!!modal}
        onOpenChange={(open) => {
          if (!open) setModal("");
        }}
        title={
          {
            settings: "Workspace settings",
            models: "Free model management",
            projects: "Projects",
            debug: "API inspector",
            file: "Create a file",
          }[modal || "settings"]
        }
      >
        {modal === "settings" && (
          <div className="settings-content">
            <div className="setting-row">
              <div>
                <strong>Appearance</strong>
                <p>Choose your working environment.</p>
              </div>
              <Button
                variant="secondary"
                onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
              >
                {theme === "dark" ? <Sun size={15} /> : <Moon size={15} />}{" "}
                {theme === "dark" ? "Light" : "Dark"}
              </Button>
            </div>
            <div className="setting-block">
              <h3>OpenCode connection</h3>
              <p>
                Use a private Railway agent service. Configure
                OPENCODE_SERVER_URL, OPENCODE_SERVER_USERNAME,
                OPENCODE_SERVER_PASSWORD and APP_AUTH_SECRET as server
                environment variables.
              </p>
              <p>
                Deploy the included worker/Dockerfile for file editing and
                container isolation. Mount persistent volumes for project files,
                agent state and the app’s metadata.
              </p>
              <p className="small-note">
                OpenCode API version 2.4.3 · Single-user access · Free-only
                model checks
              </p>
            </div>
            <div className="setting-block">
              <h3>Free models and limits</h3>
              <p>
                Model discovery refreshes every five minutes. Free access can be
                temporary or rate limited. A deployment owner must verify the
                current OpenCode terms before enabling
                OPENCODE_FREE_TERMS_VERIFIED.
              </p>
              <a
                href="https://opencode.ai/docs/console/models/#free-models"
                target="_blank"
                rel="noreferrer"
              >
                Read OpenCode’s free model terms <ExternalLink size={12} />
              </a>
            </div>
            <Button variant="secondary" onClick={() => setModal("debug")}>
              <Bug size={15} />
              Open API inspector
            </Button>
          </div>
        )}
        {modal === "models" && (
          <div>
            <div className="dialog-actions">
              <span className="small-note">
                {modelsChecked
                  ? "Checked " + new Date(modelsChecked).toLocaleTimeString()
                  : "Not checked"}
              </span>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => loadModels()}
              >
                <RefreshCw size={13} />
                Refresh
              </Button>
            </div>
            {limitation && <div className="error-box">{limitation}</div>}
            {models.map((m) => (
              <button
                className="model-row"
                key={m.id}
                onClick={() => {
                  setModel(m.id);
                  setModal("");
                }}
              >
                <span>
                  <strong>{m.name}</strong>
                  <small>
                    {m.providerID} / {m.id}
                  </small>
                </span>
                <span className="free-pill">Free</span>
                {model === m.id && <Check size={16} />}
              </button>
            ))}
            <p className="small-note">
              Only enabled OpenCode models with zero input, output and cache
              prices across all tiers are eligible. No paid fallback.
            </p>
          </div>
        )}
        {modal === "projects" && (
          <div>
            {projects.map((p) => (
              <button
                className="model-row"
                key={p.id}
                onClick={() => {
                  fresh();
                  setProject(p.id);
                  setModal("");
                }}
              >
                <FolderOpen size={18} />
                <span>
                  <strong>{p.name}</strong>
                  <small>Isolated server workspace</small>
                </span>
                {p.id === project && <Check size={16} />}
              </button>
            ))}
            <p className="small-note">
              Projects are registered in deployment settings. Each project must
              use its own isolated agent container and volume. See the included
              README for adding one.
            </p>
          </div>
        )}
        {modal === "debug" && (
          <div className="debug-content">
            <Button
              size="sm"
              variant="secondary"
              onClick={() =>
                api("debug")
                  .then((r) => setDebug(r.entries))
                  .catch(fail)
              }
            >
              <RefreshCw size={13} />
              Refresh
            </Button>
            <p className="small-note">
              Server-controlled requests, redacted before storage. Session{" "}
              {session?.id || "none"} ·{" "}
              {models.find((m) => m.id === model)?.name || "no model"}
            </p>
            {debug.map((d, i) => (
              <details key={i}>
                <summary>
                  {new Date(d.time).toLocaleTimeString()} · {d.operation} ·{" "}
                  {d.latency} ms
                </summary>
                <pre>{text(JSON.parse(d.payload))}</pre>
              </details>
            ))}
            <h3>Live session events</h3>
            {events
              .slice(-30)
              .reverse()
              .map((e) => (
                <details key={e.id}>
                  <summary>{e.type}</summary>
                  <pre>{text(e)}</pre>
                </details>
              ))}
          </div>
        )}
        {modal === "file" && (
          <form onSubmit={createFile}>
            <label>
              Project-relative path
              <input
                required
                value={newPath}
                onChange={(e) => setNewPath(e.target.value)}
                placeholder="src/App.tsx"
              />
            </label>
            <Button>Create file</Button>
          </form>
        )}
      </Dialog>
      <Dialog
        open={permissions.length > 0}
        onOpenChange={() => {}}
        title="OpenCode needs your permission"
      >
        {permissions[0] && (
          <>
            <div className="permission-description">
              <ShieldCheck size={24} />
              <div>
                <strong>{permissions[0].action}</strong>
                <p>
                  {permissions[0].message ||
                    "Review this action before allowing the agent to proceed."}
                </p>
              </div>
            </div>
            <pre className="permission-resources">
              {permissions[0].resources.join("\n")}
            </pre>
            <div className="dialog-actions">
              <Button
                variant="secondary"
                disabled={sending}
                onClick={() => permission(permissions[0].id, "reject")}
              >
                Deny
              </Button>
              <Button
                disabled={sending || mode === "plan"}
                onClick={() => permission(permissions[0].id, "once")}
              >
                Allow once
              </Button>
            </div>
            {mode === "plan" && (
              <p className="small-note">
                Plan mode restricts modifications. Deny this request and switch
                to Build mode to continue implementation.
              </p>
            )}
          </>
        )}
      </Dialog>
      <Dialog
        open={confirmCommand}
        onOpenChange={setConfirmCommand}
        title="Run development command?"
      >
        <p>This command runs in the project’s agent container.</p>
        <pre className="permission-resources">{command}</pre>
        <div className="dialog-actions">
          <Button variant="secondary" onClick={() => setConfirmCommand(false)}>
            Cancel
          </Button>
          <Button onClick={runCommand}>Approve and run</Button>
        </div>
      </Dialog>
      <Dialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title="Delete this file?"
      >
        <p>{file}</p>
        <p>This removes the file from the project workspace.</p>
        <Button variant="destructive" onClick={deleteFile}>
          Delete file
        </Button>
      </Dialog>
    </div>
  );
}
