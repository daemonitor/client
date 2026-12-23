// Run: bun test/saveKey.check.ts
// A bare --key must reach credentials.json, or a unit installed with
// `--key K --endpoint U --install-service` starts with nothing.
import assert from "node:assert/strict"
import { mkdtempSync, readFileSync, statSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { loadConfig, loadCredentials, saveCredentials, saveForService } from "../lib/config.js"

const dir = mkdtempSync(join(tmpdir(), "dm-key-"))
const written = saveForService({ key: "k-new", endpoint: "https://tenant.example/api", plugins: ["os", "docker"], dir }, { plugins: ["os"], connectors: ["rest-api"] }, null)
assert.equal(written.length, 2)
assert.deepEqual(loadCredentials(dir), { systemKey: "k-new", endpoint: "https://tenant.example/api" })
assert.equal(statSync(join(dir, "credentials.json")).mode & 0o777, 0o600, "the key file is private")
const { config } = loadConfig(undefined, dir)
assert.deepEqual(config.plugins, ["os", "docker"])
assert.deepEqual(config.connectors, ["rest-api"], "the rest of the config is kept")

// Same key again with no endpoint: what enrollment recorded stays.
const enrolled = mkdtempSync(join(tmpdir(), "dm-key-"))
saveCredentials({ systemKey: "k1", systemId: "s1", name: "web", endpoint: "https://tenant.example/api" }, enrolled)
saveForService({ key: "k1", dir: enrolled }, {}, loadCredentials(enrolled))
assert.deepEqual(loadCredentials(enrolled), { systemKey: "k1", systemId: "s1", name: "web", endpoint: "https://tenant.example/api" })
// A different key is a different identity: the old system id must not stick to it.
saveForService({ key: "k2", dir: enrolled }, {}, loadCredentials(enrolled))
assert.deepEqual(loadCredentials(enrolled), { systemKey: "k2", endpoint: "https://tenant.example/api" })

// Nothing on the command line, nothing written.
assert.deepEqual(saveForService({ dir: mkdtempSync(join(tmpdir(), "dm-key-")) }, {}, null), [])
assert.equal(JSON.parse(readFileSync(join(dir, "client.config.json"), "utf8")).plugins.length, 2)

console.log("saveKey.check ok")
