# Prompt Enhancer

Prompt Enhancer rewrites a draft in the Paseo composer. Quick improvement uses your saved defaults. Goal Improve prepares a `/goal` command for review. Both work on your first prompt, including on the New workspace screen. In existing chats, Advanced also lets you choose a scenario, edit its instruction and set a history limit for one request. You can undo the last replacement. The plugin leaves the rewritten draft in the composer for you to send.

Choose a provider and model configured on the selected host in the plugin settings. The built-in scenarios make text concise, improve readability or clarify it. The initial scenarios include adapted DSH Prompt Enhance and OpenAI prompt-editing strategies and can be edited or removed, and you can add your own, choose a default, and rename or hide each composer button. Their default names are “Prompt Import”, “Prompt Advance” and “Goal Improve”. The `/goal` command requires a compatible target agent, such as Codex with goals enabled.

History limits are measured in characters and default to zero. Goal Improve has an editable instruction and a separate limit and tool-history setting. You can include recent user and assistant messages and optionally tool calls and results. The selected provider receives the draft, instruction and selected history. First prompts include no history.

With Fast Claude CLI mode off, the plugin uses your configured Paseo provider and its normal permissions. For first prompts it creates a background workspace for each rewrite. It archives the helper and workspace afterward. Paseo may keep a single `prompt-enhancer` project entry and archived history. The provider may also retain the request. The plugin never approves permissions automatically.

Fast Claude CLI mode is optional and requires an authenticated Claude CLI on the selected host. It skips custom Paseo provider commands and environment settings, disables tools and session persistence, and requests low effort.

The plugin requires Paseo 0.16 or later. First-prompt requests have been tested on a 0.21.3 host with Claude and Codex. The stable 0.16 release, remote hosts and recovery after host interruption remain unverified.
