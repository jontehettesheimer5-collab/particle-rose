export type Model = {
  id: string;
  providerID: string;
  name: string;
  enabled: boolean;
  status: string;
  cost: {
    input: number;
    output: number;
    cache: { read: number; write: number };
  }[];
  capabilities: { tools: boolean; input: string[]; output: string[] };
};
export type Project = {
  id: string;
  name: string;
  url: string;
  directory: string;
  kind: "gateway" | "direct";
  username?: string;
  password?: string;
  previewUrl?: string;
  termsVerified: boolean;
};
export type Session = {
  id: string;
  project_id: string;
  title: string;
  mode: "plan" | "build";
  created: number;
  busy?: boolean;
};
export type Permission = {
  id: string;
  sessionID: string;
  action: string;
  resources: string[];
  message?: string;
};
export type ContentPart = {
  type: string;
  text?: string;
  name?: string;
  id?: string;
  state?: {
    status: string;
    input?: unknown;
    content?: unknown;
    error?: string;
  };
};
export type Message = {
  id: string;
  type: string;
  text?: string;
  content?: ContentPart[];
  command?: string;
  output?: { output: string };
  tokens?: unknown;
  error?: unknown;
  retry?: {
    attempt: number;
    at: number;
    error: { message: string; type?: string };
  };
  time: { created: number; completed?: number };
};
export type AgentEvent = {
  id: string;
  type: string;
  created: number;
  data: Record<string, unknown>;
  location?: unknown;
};
