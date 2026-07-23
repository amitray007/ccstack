import type { PermissionRuleItem } from "./permissions-api";

export type SandboxObject = Record<string, unknown>;

export interface SandboxFinding {
  level: "danger" | "warn" | "ok" | "info";
  title: string;
  detail: string;
}

export interface PermissionSandboxEffect {
  kind: "write-allow" | "read-deny" | "write-deny" | "domain-allow" | "domain-deny";
  value: string;
  rule: string;
  sourceLabel: string;
  path?: string;
}

const KNOWN_TOP_LEVEL = new Set([
  "enabled",
  "autoAllowBashIfSandboxed",
  "allowUnsandboxedCommands",
  "excludedCommands",
  "failIfUnavailable",
  "enabledPlatforms",
  "network",
  "filesystem",
  "credentials",
]);

const KNOWN_NESTED: Record<string, Set<string>> = {
  network: new Set([
    "allowedDomains",
    "deniedDomains",
    "allowUnixSockets",
    "denyUnixSockets",
    "allowLocalBinding",
    "httpProxyPort",
    "socksProxyPort",
    "enableWeakerNetworkIsolation",
  ]),
  filesystem: new Set([
    "allowRead",
    "denyRead",
    "allowWrite",
    "denyWrite",
    "allowManagedReadPathsOnly",
    "allowManagedWritePathsOnly",
  ]),
  credentials: new Set(["files", "envVars", "allowPlaintextInject"]),
};

export function asSandboxObject(value: unknown): SandboxObject {
  return isRecord(value) ? clone(value) : {};
}

export function readSandboxBoolean(
  sandbox: SandboxObject,
  key: string,
  fallback = false,
) {
  return typeof sandbox[key] === "boolean" ? sandbox[key] as boolean : fallback;
}

export function readSandboxStringList(
  sandbox: SandboxObject,
  section: string | null,
  key: string,
) {
  const owner = section ? recordAt(sandbox, section) : sandbox;
  const value = owner?.[key];
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
}

export function setSandboxBoolean(
  sandbox: SandboxObject,
  key: string,
  value: boolean,
) {
  const next = clone(sandbox);
  next[key] = value;
  return next;
}

export function setSandboxStringList(
  sandbox: SandboxObject,
  section: string | null,
  key: string,
  values: string[],
) {
  const next = clone(sandbox);
  const cleaned = [...new Set(values.map((value) => value.trim()).filter(Boolean))];
  if (!section) {
    if (cleaned.length) next[key] = cleaned;
    else delete next[key];
    return next;
  }
  const current = recordAt(next, section);
  const owner = current ? clone(current) : {};
  if (cleaned.length) owner[key] = cleaned;
  else delete owner[key];
  if (Object.keys(owner).length) next[section] = owner;
  else delete next[section];
  return next;
}

export function addCommonCredentialProtection(sandbox: SandboxObject) {
  const next = clone(sandbox);
  const current = recordAt(next, "credentials");
  const credentials = current ? clone(current) : {};
  const files = Array.isArray(credentials.files) ? clone(credentials.files) : [];
  const envVars = Array.isArray(credentials.envVars) ? clone(credentials.envVars) : [];

  for (const path of ["~/.ssh", "~/.aws/credentials"]) {
    if (!files.some((entry) => isRecord(entry) && entry.path === path)) {
      files.push({ path, mode: "deny" });
    }
  }
  for (const name of ["GITHUB_TOKEN", "NPM_TOKEN", "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY"]) {
    if (!envVars.some((entry) => isRecord(entry) && entry.name === name)) {
      envVars.push({ name, mode: "deny" });
    }
  }

  credentials.files = files;
  credentials.envVars = envVars;
  next.credentials = credentials;
  return next;
}

export function commonCredentialCoverage(sandbox: SandboxObject) {
  const credentials = recordAt(sandbox, "credentials");
  const files = Array.isArray(credentials?.files) ? credentials.files : [];
  const envVars = Array.isArray(credentials?.envVars) ? credentials.envVars : [];
  const protectedFiles = ["~/.ssh", "~/.aws/credentials"].filter((path) =>
    files.some((entry) => isRecord(entry) && entry.path === path && entry.mode === "deny")
  );
  const protectedEnvVars = ["GITHUB_TOKEN", "NPM_TOKEN", "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY"]
    .filter((name) =>
      envVars.some((entry) => isRecord(entry) && entry.name === name
        && (entry.mode === "deny" || entry.mode === "mask"))
    );
  return { protectedFiles, protectedEnvVars };
}

export function sandboxFindings(sandbox: SandboxObject): SandboxFinding[] {
  const findings: SandboxFinding[] = [];
  const enabled = readSandboxBoolean(sandbox, "enabled");
  if (!enabled) {
    findings.push({
      level: "warn",
      title: "Sandbox is not enabled here",
      detail: "Bash subprocesses are not constrained by this settings opinion.",
    });
  } else {
    findings.push({
      level: "ok",
      title: "Bash sandbox enabled",
      detail: "Filesystem and network boundaries apply to Bash subprocesses only.",
    });
  }

  if (sandbox.allowUnsandboxedCommands !== false) {
    findings.push({
      level: "warn",
      title: "Unsandboxed escape hatch remains available",
      detail: "Claude may retry a failed Bash command outside the sandbox after permission review.",
    });
  }

  const excluded = readSandboxStringList(sandbox, null, "excludedCommands");
  if (excluded.length) {
    findings.push({
      level: "danger",
      title: `${excluded.length} excluded ${excluded.length === 1 ? "command" : "commands"}`,
      detail: "Excluded commands always run outside the sandbox and merge across settings scopes.",
    });
  }

  const network = recordAt(sandbox, "network");
  const filesystem = recordAt(sandbox, "filesystem");
  if (readBoolean(network, "enableWeakerNetworkIsolation")
    || readBoolean(sandbox, "enableWeakerNestedSandbox")
    || readBoolean(sandbox, "allowAppleEvents")) {
    findings.push({
      level: "danger",
      title: "Weaker isolation is configured",
      detail: "Advanced settings preserve a known boundary-widening option.",
    });
  }
  if (readSandboxStringList(sandbox, "network", "allowUnixSockets").includes("*")) {
    findings.push({
      level: "danger",
      title: "All Unix sockets are allowed",
      detail: "Socket access can bypass the intended network boundary.",
    });
  }
  const wideningCount =
    readSandboxStringList(sandbox, "filesystem", "allowRead").length
    + readSandboxStringList(sandbox, "filesystem", "allowWrite").length
    + readSandboxStringList(sandbox, "network", "allowedDomains").length;
  if (wideningCount) {
    findings.push({
      level: "info",
      title: `${wideningCount} explicit boundary ${wideningCount === 1 ? "allowance" : "allowances"}`,
      detail: "Review allowed paths and domains together with permission-derived entries.",
    });
  }

  const coverage = commonCredentialCoverage(sandbox);
  if (coverage.protectedFiles.length < 2 || coverage.protectedEnvVars.length < 4) {
    findings.push({
      level: "warn",
      title: "Common credentials are not fully protected",
      detail: "Sandboxed Bash inherits readable files and environment variables unless they are denied or masked.",
    });
  }
  if (enabled && sandbox.failIfUnavailable !== true) {
    findings.push({
      level: "info",
      title: "Fallback remains permissive",
      detail: "If the sandbox runtime is unavailable, Claude may warn and continue unsandboxed.",
    });
  }
  if (enabled && sandbox.allowUnsandboxedCommands === false && sandbox.failIfUnavailable === true) {
    findings.push({
      level: "ok",
      title: "Strict startup posture",
      detail: "Unsandboxed retries are blocked and missing sandbox support prevents startup.",
    });
  }
  if (filesystem && Object.keys(filesystem).length === 0) {
    findings.push({
      level: "info",
      title: "No explicit filesystem policy",
      detail: "Claude defaults still apply; enabling the sandbox does not make all home-directory files unreadable.",
    });
  }
  return findings;
}

export function permissionSandboxEffects(rules: PermissionRuleItem[]) {
  const effects: PermissionSandboxEffect[] = [];
  for (const item of rules) {
    if (!item.active) continue;
    const parsed = parsePermissionRule(item.rule);
    if (!parsed) continue;
    const base = {
      value: parsed.value,
      rule: item.rule,
      sourceLabel: item.sourceLabel,
      path: item.path,
    };
    if (item.bucket === "allow" && parsed.tool === "Edit") {
      effects.push({ ...base, kind: "write-allow" });
    } else if (item.bucket === "deny" && parsed.tool === "Read") {
      effects.push({ ...base, kind: "read-deny" });
    } else if (item.bucket === "deny" && parsed.tool === "Edit") {
      effects.push({ ...base, kind: "write-deny" });
    } else if (parsed.tool === "WebFetch" && item.bucket === "allow") {
      effects.push({ ...base, kind: "domain-allow" });
    } else if (parsed.tool === "WebFetch" && item.bucket === "deny") {
      effects.push({ ...base, kind: "domain-deny" });
    }
  }
  return effects;
}

export function unknownSandboxFields(sandbox: SandboxObject) {
  const unknown: string[] = [];
  for (const [key, value] of Object.entries(sandbox)) {
    if (!KNOWN_TOP_LEVEL.has(key)) {
      unknown.push(key);
      continue;
    }
    const knownNested = KNOWN_NESTED[key];
    if (knownNested && isRecord(value)) {
      for (const nested of Object.keys(value)) {
        if (!knownNested.has(nested)) unknown.push(`${key}.${nested}`);
      }
    }
  }
  return unknown;
}

export function resolveSandboxPath(
  value: string,
  sourcePath: string,
  scope: "user" | "project" | "local",
  projectDir?: string,
  homeDir?: string,
) {
  const trimmed = value.trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("/")) return normalizePosix(trimmed);
  const home = homeDir ?? inferHome(sourcePath, scope);
  if (trimmed === "~") return home ?? trimmed;
  if (trimmed.startsWith("~/")) {
    return home ? normalizePosix(`${home}/${trimmed.slice(2)}`) : trimmed;
  }
  const base = scope === "user" ? dirname(sourcePath) : projectDir;
  return base ? normalizePosix(`${base}/${trimmed.replace(/^\.\//, "")}`) : trimmed;
}

function parsePermissionRule(rule: string) {
  const match = /^(Edit|Read|WebFetch)\((.*)\)$/.exec(rule.trim());
  if (!match) return null;
  const tool = match[1] as "Edit" | "Read" | "WebFetch";
  const raw = (match[2] ?? "").trim();
  const value = tool === "WebFetch" ? raw.replace(/^domain:/, "") : raw;
  return value ? { tool, value } : null;
}

function recordAt(value: SandboxObject, key: string) {
  return isRecord(value[key]) ? value[key] as SandboxObject : undefined;
}

function readBoolean(value: unknown, key: string) {
  return isRecord(value) && value[key] === true;
}

function isRecord(value: unknown): value is SandboxObject {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function inferHome(sourcePath: string, scope: "user" | "project" | "local") {
  const userHome = /^\/Users\/[^/]+/.exec(sourcePath)?.[0]
    ?? /^\/home\/[^/]+/.exec(sourcePath)?.[0];
  if (userHome) return userHome;
  if (scope !== "user") return undefined;
  const marker = "/.claude/";
  const index = sourcePath.indexOf(marker);
  return index > 0 ? sourcePath.slice(0, index) : undefined;
}

function dirname(path: string) {
  const index = path.lastIndexOf("/");
  return index > 0 ? path.slice(0, index) : "/";
}

function normalizePosix(path: string) {
  const absolute = path.startsWith("/");
  const parts: string[] = [];
  for (const part of path.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") parts.pop();
    else parts.push(part);
  }
  return `${absolute ? "/" : ""}${parts.join("/")}` || (absolute ? "/" : ".");
}
