# Prompt Enhancer

Prompt Enhancer rewrites drafts in the Paseo composer using a provider and model configured on the selected host. Quick uses saved settings. Goal Improve prepares a `/goal` command for a compatible agent, such as Codex with goals enabled. Both actions work on the first prompt of a new agent and on the New workspace screen, with or without Fast Claude CLI mode. In an existing chat, Advanced also lets you select a scenario, edit its instruction and override the history character limit. Undo restores the text present immediately before replacement. The plugin never submits the rewritten draft to the conversation.

In the plugin settings, select a provider, model and default scenario. You can edit or remove the initial scenarios and add your own. DSH Prompt Enhance adapts the upstream strategy for English output and this plugin’s input format; see `THIRD_PARTY_NOTICES.md`. OpenAI Prompt Editing adapts [OpenAI’s public prompt-editing guidance](https://developers.openai.com/api/docs/guides/prompt-generation) without the analysis output. The three button names and their visibility are configurable; defaults are “Prompt Import”, “Prompt Advance” and “Goal Improve”. History limits default to zero; a positive limit includes recent conversation text and can optionally include tool calls and results. Goal Improve has its own editable instruction, history limit and tool inclusion settings.

The selected provider receives the draft, instruction and selected history. First prompts have no conversation history. The standard path uses a background agent with the provider's normal permissions. The plugin never approves permission requests automatically. In an existing chat it archives only the helper. For first prompts, each helper gets its own [background workspace](https://paseo.sh/docs/sdk/workspaces.md) under `$PASEO_HOME/plugin-data/prompt-enhancer`. The plugin archives that workspace after success or failure. Paseo can retain one project entry for this directory and the archived history. The provider may also retain the request.

Fast Claude CLI mode is optional. It uses the authenticated Claude CLI on the selected host and skips custom Paseo provider commands and environment settings. The plugin disables tools, customizations and session persistence for this mode and requests low effort. Some models may still use internal reasoning.

## Compatibility and status

The manifest declares Paseo `>=0.16.0`. The stable 0.16 release has not been verified. Earlier checks covered Quick, Undo, Advanced and history on a separate 0.16.0-beta.2 daemon with desktop web and Android clients. First-prompt RPC checks on an isolated Paseo 0.21.3 daemon covered Claude and Codex with fast mode off, including cleanup after an unavailable provider. Remote hosts and recovery after a daemon interruption or failed cleanup remain unverified.

The project is being prepared for release; it has not been submitted to the Paseo registry.

## Development

Use Node.js and npm, then install the locked development dependencies and run:

```sh
npm ci
npm test
npm run typecheck
npm pack --dry-run --ignore-scripts
```

Tests use fakes and do not contact a provider. End-to-end tests require a separate isolated daemon and a compatible client. Do not use an existing daemon for testing. See the [design](docs/specs/2026-11-11-prompt-enhancer-design.md), [plan](docs/plans/2026-11-11-prompt-enhancer.md), and [feasibility notes](docs/feasibility/paseo-api.md).
