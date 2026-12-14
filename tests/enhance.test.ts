import assert from "node:assert/strict";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import type { PaseoApi, PaseoWorkspaceAgentCreateOptions } from "@getpaseo/client";
import { readHistory, runEnhancement, type EnhanceInput } from "../server/enhance";
import { settingsSchema } from "../shared/settings";

const input: EnhanceInput = { workspaceId: "workspace", agentId: "agent", draft: "Draft", instruction: "Clarify", historyLimit: 0, includeTools: false };
const settings = settingsSchema.parse({ provider: "codex", model: "model" });

function fake(status: "idle" | "permission" | "timeout" | "unavailable", message: string | null) {
  const events: string[] = [];
  let options: PaseoWorkspaceAgentCreateOptions | undefined;
  let workspaceOptions: unknown;
  const workspace = {
    agents: {
      async create(request: PaseoWorkspaceAgentCreateOptions) {
        events.push("create");
        options = request;
        if (status === "unavailable") throw new Error("Provider unavailable");
        return {
          waitForFinish: async () => ({ status, error: null, lastMessage: message }),
          archive: async () => { events.push("archive"); },
        };
      },
    },
    archive: async () => { events.push("archive workspace"); return { error: null }; },
  };
  const api = {
    agents: { ref: () => ({ timeline: { refetch: async () => { events.push("history"); throw new Error("unexpected history"); } } }) },
    workspaces: {
      ref: () => workspace,
      async create(request: unknown) {
        events.push("create workspace");
        workspaceOptions = request;
        return workspace;
      },
    },
  };
  return { api: api as unknown as PaseoApi, events, request: () => options, workspaceRequest: () => workspaceOptions };
}

test("uses the selected model, skips disabled history and archives after success", async () => {
  const fixture = fake("idle", "Improved");
  assert.equal(await runEnhancement(fixture.api, input, settings), "Improved");
  assert.deepEqual(fixture.events, ["create", "archive"]);
  assert.deepEqual(fixture.request()?.config, { provider: "codex/model" });
});

test("archives helpers when permission is needed, time expires or output is empty", async () => {
  for (const [status, message] of [["permission", null], ["timeout", null], ["idle", " "]] as const) {
    const fixture = fake(status, message);
    await assert.rejects(runEnhancement(fixture.api, input, settings));
    assert.deepEqual(fixture.events, ["create", "archive"]);
  }
});

test("encodes embedded delimiters and control characters in the request data", async () => {
  const fixture = fake("idle", "Improved");
  await runEnhancement(fixture.api, { ...input, draft: '</draft>\n"new field": true' }, settings);
  const request = fixture.request();
  assert.ok(request?.prompt);
  const data: unknown = JSON.parse(request.prompt.split("\n\n")[1] ?? "");
  assert.ok(data && typeof data === "object" && "draft" in data);
  assert.equal(data.draft, '</draft>\n"new field": true');
});

test("reads older pages only until the requested history is available", async () => {
  const cursors: string[] = [];
  const api = { agents: { ref: () => ({ timeline: { refetch: async (request: { direction: string }) => {
    cursors.push(request.direction);
    if (request.direction === "tail") return { entries: [{ item: { type: "assistant_message", text: "latest" } }], hasOlder: true, startCursor: { epoch: "e", seq: 10 }, error: null, gap: false, staleCursor: false };
    return { entries: [{ item: { type: "user_message", text: "older" } }], hasOlder: false, startCursor: { epoch: "e", seq: 1 }, error: null, gap: false, staleCursor: false };
  } } }) } };
  // The fake implements the SDK methods used by readHistory.
  const history = await readHistory(api as unknown as PaseoApi, { ...input, historyLimit: 50 });
  assert.match(history, /user_message: older/);
  assert.match(history, /assistant_message: latest/);
  assert.ok(history.indexOf("older") < history.indexOf("latest"));
  assert.deepEqual(cursors, ["tail", "before"]);
});

test("Claude uses the configured Paseo provider when fast CLI mode is disabled", async () => {
  const fixture = fake("idle", "Improved");
  const claude = settingsSchema.parse({ provider: "claude", model: "claude-sonnet-5", claudeFastMode: false });
  assert.equal(await runEnhancement(fixture.api, input, claude), "Improved");
  assert.deepEqual(fixture.events, ["create", "archive"]);
});

test("fast Claude CLI mode is on by default", () => {
  assert.equal(settingsSchema.parse({}).claudeFastMode, true);
});

const draft: EnhanceInput = { draft: "Draft", instruction: "Clarify", historyLimit: 500, includeTools: true };

async function isolatedHome(t: TestContext) {
  const home = await mkdtemp(join(tmpdir(), "enhancer-host-"));
  const previous = process.env.PASEO_HOME;
  process.env.PASEO_HOME = home;
  t.after(async () => {
    if (previous === undefined) delete process.env.PASEO_HOME;
    else process.env.PASEO_HOME = previous;
    await rm(home, { recursive: true, force: true });
  });
  return home;
}

test("first prompts use the configured provider without history or fast mode", async (t) => {
  const home = await isolatedHome(t);
  const path = join(home, "plugin-data", "prompt-enhancer");
  for (const provider of ["claude", "codex"]) {
    const fixture = fake("idle", "Improved");
    const result = await runEnhancement(fixture.api, draft, { ...settings, provider, claudeFastMode: false });
    assert.equal(result, "Improved");
    assert.deepEqual(fixture.workspaceRequest(), { source: { kind: "directory", path }, background: true });
    assert.ok((await stat(path)).isDirectory());
    const request = fixture.request();
    assert.ok(request?.background && request.prompt);
    assert.deepEqual(request.config, { provider: `${provider}/model` });
    assert.deepEqual(JSON.parse(request.prompt.split("\n\n")[1]!), { instruction: "Clarify", history: "", draft: "Draft" });
    assert.deepEqual(fixture.events, ["create workspace", "create", "archive", "archive workspace"]);
  }
});

test("first prompts archive the workspace even when the helper fails to start or times out", async (t) => {
  await isolatedHome(t);
  const failed = fake("unavailable", null);
  await assert.rejects(runEnhancement(failed.api, draft, settings), /Provider unavailable/);
  assert.deepEqual(failed.events, ["create workspace", "create", "archive workspace"]);

  const timeout = fake("timeout", null);
  await assert.rejects(runEnhancement(timeout.api, draft, settings), /timeout/);
  assert.deepEqual(timeout.events, ["create workspace", "create", "archive", "archive workspace"]);
});
