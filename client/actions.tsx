import { useRef, useState, useSyncExternalStore } from "react";
import { Pressable, Text, View } from "react-native";
import { useComposer, useSettings, useSubscription, type PluginButtonContentProps, type PluginButtonRegistration, type PluginClientContext } from "@getpaseo/plugin/client";
import { Action, TextInput } from "@getpaseo/plugin/client/ui";
import { settingsRpc } from "@getpaseo/plugin";
import { enhancementStatus, startEnhancement } from "../shared/enhance";
import { preferences, settingsSchema, visibilityChanges, type Preferences, type Presentation } from "../shared/settings";
import { applyImprovement, createUndoStore, goalCommand, type DraftTarget } from "./draft";
import { createVisibilityState } from "./visibility";
import { applyPresentation } from "./presentation";

interface AgentActions { quick: PluginButtonRegistration; advanced: PluginButtonRegistration; goal: PluginButtonRegistration; undo: PluginButtonRegistration }

export function registerActions(client: PluginClientContext): { cleanup(): void; setPresentation(value: Presentation): void } {
  const registrations = new Map<string, AgentActions>();
  const busy = new Set<string>();
  const previous = new Map<string, string>();
  const lifetime = new AbortController();
  const draftUndo = createUndoStore();
  let presentation: Presentation = { showQuick: false, showAdvanced: false, showGoal: false, quickLabel: "Prompt Import", advancedLabel: "Prompt Advance", goalLabel: "Goal Improve" };

  const visibility = createVisibilityState<Presentation>((value) => {
    presentation = value;
    for (const registration of registrations.values()) applyPresentation(registration, value);
  });
  const setPresentation = visibility.update;

  function SettingsBridge() {
    useSubscription(visibilityChanges, {}, setPresentation);
    return null;
  }
  const removeSettingsBridge = client.addComposerItem({ id: "settings-bridge", Component: SettingsBridge });
  const removeDraftItems = [
    client.addComposerItem({ id: "draft-quick", Component: DraftQuick }),
    client.addComposerItem({ id: "draft-goal", Component: DraftGoal }),
    client.addComposerItem({ id: "draft-undo", Component: DraftUndo }),
  ];
  void visibility.loadInitial(async () => {
    const result = await client.rpc(settingsRpc(preferences.id).read, {});
    if (result.status !== "ready") throw new Error(result.error);
    return settingsSchema.parse(result.values);
  }).catch((error: unknown) => { if (!lifetime.signal.aborted) console.error("Prompt Enhancer settings unavailable", error); });

  /** Sends the composer's draft for improvement, writes the result back and returns the draft it replaced. */
  async function improve(target: () => DraftTarget | undefined, request: { workspaceId?: string; agentId?: string; instruction: string; historyLimit: number; includeTools: boolean }, format: (text: string) => string = (text) => text): Promise<{ previous: string; result: string }> {
    const initial = target();
    if (!initial?.prompt.trim()) throw new Error("Write a prompt first.");
    const { operationId } = await client.rpc(startEnhancement, { ...request, draft: initial.prompt });
    const deadline = Date.now() + 180_000;
    let text: string | null = null;
    while (Date.now() < deadline && !lifetime.signal.aborted) {
      const result = await client.rpc(enhancementStatus, { operationId });
      if (result.status === "error") throw new Error(result.message);
      if (result.status === "complete") { text = result.text; break; }
      await new Promise<void>((resolve) => setTimeout(resolve, 1_000));
    }
    if (text === null) throw new Error("The enhancement did not complete in time.");
    const current = target();
    if (!current || lifetime.signal.aborted) throw new Error("This composer is no longer available.");
    const result = format(text);
    return { previous: applyImprovement(current, result), result };
  }

  async function run(workspaceId: string, agentId: string, instruction: string, historyLimit: number, includeTools: boolean, format?: (text: string) => string): Promise<void> {
    if (busy.has(agentId)) throw new Error("An enhancement is already running.");
    busy.add(agentId);
    registrations.get(agentId)?.quick.update({ disabled: true });
    registrations.get(agentId)?.goal.update({ disabled: true });
    try {
      const { previous: text } = await improve(() => client.composers({ agentId })[0], { workspaceId, agentId, instruction, historyLimit, includeTools }, format);
      previous.set(agentId, text);
      registrations.get(agentId)?.undo.update({ visible: true });
    } finally {
      busy.delete(agentId);
      registrations.get(agentId)?.quick.update({ disabled: false });
      registrations.get(agentId)?.goal.update({ disabled: false });
    }
  }

  async function readSettings(): Promise<Preferences> {
    const stored = await client.rpc(settingsRpc(preferences.id).read, {});
    if (stored.status !== "ready") throw new Error(stored.error);
    return settingsSchema.parse(stored.values);
  }

  function quickInstruction(settings: Preferences): string {
    const scenario = settings.scenarios.find((item) => item.id === settings.defaultScenario);
    if (!scenario) throw new Error("Choose a default scenario in settings.");
    return scenario.instruction;
  }

  async function quick(workspaceId: string, agentId: string): Promise<void> {
    const settings = await readSettings();
    await run(workspaceId, agentId, quickInstruction(settings), settings.historyLimit, settings.includeTools);
  }

  async function goal(workspaceId: string, agentId: string): Promise<void> {
    const settings = await readSettings();
    await run(workspaceId, agentId, settings.goalInstruction, settings.goalHistoryLimit, settings.goalIncludeTools, goalCommand);
  }

  // Composer pills only exist for running agents, so the first prompt of a new agent (and the
  // New workspace screen) gets the same actions as composer items, which Paseo renders there too.
  function useDraftComposer() {
    const composer = useComposer();
    const settings = useSettings(preferences);
    const live = useRef(composer);
    live.current = composer;
    const visible = composer.context !== "agent" && settings.status === "ready";
    return { composer, live, settings: visible ? settings.values : null };
  }

  function DraftQuick() {
    const { live, settings } = useDraftComposer();
    if (!settings?.showQuick) return null;
    return <Action title={settings.quickLabel} icon="Sparkles" onPress={async () => {
      const current = await readSettings();
      draftUndo.set(await improve(() => live.current, { instruction: quickInstruction(current), historyLimit: 0, includeTools: false }));
    }} />;
  }

  function DraftGoal() {
    const { live, settings } = useDraftComposer();
    if (!settings?.showGoal) return null;
    return <Action title={settings.goalLabel} icon="Target" onPress={async () => {
      const current = await readSettings();
      draftUndo.set(await improve(() => live.current, { instruction: current.goalInstruction, historyLimit: 0, includeTools: false }, goalCommand));
    }} />;
  }

  function DraftUndo() {
    const { composer, live, settings } = useDraftComposer();
    const last = useSyncExternalStore(draftUndo.subscribe, draftUndo.get, draftUndo.get);
    // Offer undo only while this composer still holds the improved text.
    if (!settings || !last || composer.prompt !== last.result) return null;
    return <Action title="Undo prompt improvement" icon="Undo2" onPress={() => { live.current.setPrompt(last.previous); draftUndo.set(null); }} />;
  }

  function Advanced(props: PluginButtonContentProps) {
    const settings = useSettings(preferences);
    const [selected, setSelected] = useState("");
    const [instruction, setInstruction] = useState("");
    const [edited, setEdited] = useState(false);
    const [limit, setLimit] = useState("");
    const [running, setRunning] = useState(false);
    const [error, setError] = useState("");
    if (props.context !== "agent") return null;
    if (settings.status !== "ready") return <Text style={{ color: props.theme.colors.foreground }}>Settings are unavailable.</Text>;
    const { agentId, workspaceId } = props;
    const scenarios = settings.values.scenarios;
    const current = selected || settings.values.defaultScenario;
    const active = scenarios.find((scenario) => scenario.id === current);
    const text = edited ? instruction : active?.instruction ?? "";
    const runAdvanced = async () => {
      const count = limit === "" ? settings.values.historyLimit : Number(limit);
      if (!Number.isSafeInteger(count) || count < 0 || !text.trim()) { setError("Enter an instruction and a nonnegative character limit."); return; }
      setRunning(true); setError("");
      try { await run(workspaceId, agentId, text, count, settings.values.includeTools); props.close(); }
      catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
      finally { setRunning(false); }
    };
    return <View style={{ padding: 16, gap: 10 }}>
      <Text style={{ color: props.theme.colors.foreground }}>Scenario</Text>
      {scenarios.map((scenario) => <Pressable key={scenario.id} accessibilityRole="button" onPress={() => { setSelected(scenario.id); setInstruction(scenario.instruction); setEdited(true); }}><Text style={{ color: props.theme.colors.foreground }}>{scenario.id === current ? "● " : "○ "}{scenario.name}</Text></Pressable>)}
      <TextInput accessibilityLabel="Instruction" multiline value={text} onChangeText={(value) => { setSelected(current); setInstruction(value); setEdited(true); }} style={{ color: props.theme.colors.foreground, borderColor: props.theme.colors.border, borderWidth: 1, padding: 8, minHeight: 80 }} />
      <TextInput accessibilityLabel="History character limit" keyboardType="numeric" value={limit} placeholder={String(settings.values.historyLimit)} placeholderTextColor={props.theme.colors.foregroundMuted} onChangeText={setLimit} style={{ color: props.theme.colors.foreground, borderColor: props.theme.colors.border, borderWidth: 1, padding: 8 }} />
      {error ? <Text style={{ color: props.theme.colors.statusDanger }}>{error}</Text> : null}
      <Pressable disabled={running} accessibilityRole="button" onPress={() => { void runAdvanced(); }}><Text style={{ color: props.theme.colors.accent }}>{running ? "Improving…" : "Improve"}</Text></Pressable>
    </View>;
  }

  function remove(agentId: string): void {
    const registration = registrations.get(agentId);
    registration?.quick.remove(); registration?.advanced.remove(); registration?.goal.remove(); registration?.undo.remove();
    registrations.delete(agentId); previous.delete(agentId);
  }
  function register(agent: { id: string; workspaceId?: string | null }): void {
    if (!agent.workspaceId || lifetime.signal.aborted || registrations.has(agent.id)) return;
    const { id: agentId, workspaceId } = agent;
    const quickButton = client.addComposerPill({ id: "quick", agentId, workspaceId, button: { title: presentation.quickLabel, label: presentation.quickLabel, icon: "Sparkles", visible: presentation.showQuick, behavior: { kind: "action", onPress: () => quick(workspaceId, agentId) } } });
    const advanced = client.addComposerPill({ id: "advanced", agentId, workspaceId, button: { title: presentation.advancedLabel, label: presentation.advancedLabel, icon: "SlidersHorizontal", visible: presentation.showAdvanced, behavior: { kind: "popover", Content: Advanced } } });
    const goalButton = client.addComposerPill({ id: "goal", agentId, workspaceId, button: { title: presentation.goalLabel, label: presentation.goalLabel, icon: "Target", visible: presentation.showGoal, behavior: { kind: "action", onPress: () => goal(workspaceId, agentId) } } });
    const undo = client.addComposerPill({ id: "undo", agentId, workspaceId, button: { title: "Undo prompt improvement", label: "Undo", icon: "Undo2", visible: false, behavior: { kind: "action", onPress() { const current = client.composers({ agentId })[0]; const text = previous.get(agentId); if (current && text !== undefined) { current.setPrompt(text); previous.delete(agentId); registrations.get(agentId)?.undo.update({ visible: false }); } } } } });
    registrations.set(agentId, { quick: quickButton, advanced, goal: goalButton, undo });
  }
  void client.paseo.agents.list({ subscribe: {}, signal: lifetime.signal }).then(({ subscription }) => {
    subscription.subscribe({
      snapshot: ({ entries }) => { for (const id of registrations.keys()) remove(id); for (const { agent } of entries) register(agent); },
      update: (message) => { if (message.type !== "agent_update") return; const update = message.payload; if (update.kind === "upsert") register(update.agent); else remove(update.agentId); },
    });
  }).catch((error: unknown) => { if (!lifetime.signal.aborted) console.error("Prompt Enhancer agent observation failed", error); });
  return {
    setPresentation,
    cleanup() { lifetime.abort(); visibility.close(); removeSettingsBridge(); for (const removeItem of removeDraftItems) removeItem(); for (const id of registrations.keys()) remove(id); },
  };
}
