// Config and credential resolution.
//
// The agent used to read ./client.config.json unconditionally and crash with an
// unhandled ENOENT when it wasn't there, which made `npx @daemonitor/client`
// impossible on a fresh machine. Nothing here throws for a missing file: a
// config is optional, and an agent with only a key and an endpoint runs the OS
// plugin.

import { readFileSync, writeFileSync } from "fs"
import { join } from "path"
import {
  CONFIG_FILENAME,
  CREDENTIALS_FILENAME,
  chownToSudoUser,
  configSearchPaths,
  ensureDir,
  stateDir,
} from "./paths.js"


/** What enrollment persists: the durable identity of this agent. */
export interface Credentials {
  systemKey: string;
  systemId?: string;
  name?: string;
  endpoint?: string;
  enrolledAt?: string;
}

export interface ResolvedConfig {
  config: Record<string, any>;
  /** Where the config came from, for the startup banner. */
  source: string;
}

const readJson = (path: string): any | null => {
  try {
    return JSON.parse(readFileSync(path, "utf8"))
  } catch (err: any) {
    // A missing file is the normal case on a fresh install. A malformed one is
    // not, and silently falling through to defaults would be worse than saying
    // so, so it's surfaced and then skipped.
    if (err?.code !== "ENOENT") {
      console.warn(`Ignoring ${path}: ${err.message}`)
    }
    return null
  }
}

/** The config the agent runs with, falling back to a single OS plugin. */
export function loadConfig(explicitPath?: string, dir?: string): ResolvedConfig {
  if (explicitPath) {
    const config = readJson(explicitPath)
    // An explicit --config that doesn't parse IS fatal: the user named a file
    // and expects it to be used, so quietly running defaults would be a lie.
    if (!config) throw new Error(`Could not read config file: ${explicitPath}`)
    return { config, source: explicitPath }
  }

  for (const path of configSearchPaths(dir)) {
    const config = readJson(path)
    if (config) return { config, source: path }
  }

  return { config: { plugins: ["os"] }, source: "defaults" }
}

export function loadCredentials(dir?: string): Credentials | null {
  const creds = readJson(join(stateDir(dir), CREDENTIALS_FILENAME))
  return creds?.systemKey ? (creds as Credentials) : null
}

export function saveCredentials(creds: Credentials, dir?: string): string {
  const target = stateDir(dir)
  ensureDir(target)
  const path = join(target, CREDENTIALS_FILENAME)
  // 0600: this file holds the ingest credential.
  writeFileSync(path, JSON.stringify(creds, null, 2) + "\n", { mode: 0o600 })
  chownToSudoUser(target)
  chownToSudoUser(path)
  return path
}

export function saveConfig(config: Record<string, any>, dir?: string): string {
  const target = stateDir(dir)
  ensureDir(target)
  const path = join(target, CONFIG_FILENAME)
  writeFileSync(path, JSON.stringify(config, null, 2) + "\n", { mode: 0o644 })
  chownToSudoUser(target)
  chownToSudoUser(path)
  return path
}

/** Normalize whatever the user gave us into a base URL with no trailing slash. */
/**
 * Your tenant's API base, or undefined when nothing names one. There is no
 * default: daemonitor.com signs people in but takes no reports, so guessing it
 * would leave an agent reporting into nothing.
 */
export function normalizeEndpoint(endpoint?: string): string | undefined {
  const value = (endpoint || "").trim().replace(/\/+$/, "")
  if (!value) return undefined
  return /^https?:\/\//.test(value) ? value : `https://${value}`
}

/** What to tell someone whose agent has no endpoint. */
export const NO_ENDPOINT = "No endpoint. Pass --endpoint https://<your tenant>/api (the command from Add system includes it), or set DAEMONITOR_ENDPOINT."

/**
 * Write down what only came in on this command line, so a service started
 * later finds it: a key given with --key (only enrollment used to save one, so
 * `--key K --endpoint U --install-service` installed a unit that started with
 * no credentials), and --plugins. Returns the paths written.
 */
export function saveForService(
  opts: { key?: string; endpoint?: string; plugins?: string[]; dir?: string },
  config: Record<string, any>,
  stored: Credentials | null,
): string[] {
  const written: string[] = []
  if (opts.key) {
    // Keep what enrollment recorded about this identity, when it's the same key.
    const same = stored?.systemKey === opts.key ? stored : null
    written.push(saveCredentials({ ...same, systemKey: opts.key, endpoint: opts.endpoint || stored?.endpoint }, opts.dir))
  }
  if (opts.plugins?.length) written.push(saveConfig({ ...config, plugins: opts.plugins }, opts.dir))
  return written
}
