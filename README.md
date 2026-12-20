# cmd-mod-advisor

| With advisor | Without advisor |
|---|---|
| ![With advisor — Forge 3D lighthouse island](screenshots/with-advisor.png) | ![Without advisor — Forge 3D lighthouse island](screenshots/without-advisor.png) |
| ![With advisor — back view](screenshots/with-advisor-back.png) | ![Without advisor — back view](screenshots/without-advisor-back.png) |

Agents act on their first plan. Sometimes a second opinion is worth more than another turn.

This [Command Code](https://commandcode.ai) mod gives the agent an **advisor** sub-agent: a stronger
reviewer model that sees the whole conversation so far (instructions, tool calls and results) and
returns structured written advice. The main model calls it before substantive work, when stuck,
before changing approach, and before declaring a task done. It has no tools, so it only advises —
it never edits your files.

## Install

```bash
cmd login                        # skip if signed in
cmd mods add cmd-mod-advisor     # add -g for all projects
```

or locally:

```bash
cmd mods add ./cmd-mod-advisor
```

That's it. Uses your Command Code key (`CMD_API_KEY` or `cmd login`). Advisor is off by default;
turn it on per project where you want it:

```
/advisor on
```

Settings are per project (nearest `.git` or `.commandcode` ancestor), so other projects stay
untouched and terminals in different projects never collide.

## See it

An abbreviated run from the 3D test below:

```
you   ▸ build a 3D lighthouse island diorama with Forge 3D ...

agent ▸ (reads the modeler, checks the scene format)
  ◆ Consulting advisor (deepseek/deepseek-v4.1-flash · effort high)…
advisor ▸ 1. Requirements ...
          2. Risks: an old localStorage scene would overwrite the default artwork;
             the existing cylinder cannot make a tapered tower; adding a mesh field
             must round-trip through serialize/validate/restore/duplicate ...
agent ▸ (adds procedural primitives, ACES tone mapping, artwork-aware camera)
  ◆ Consulting advisor (deepseek/deepseek-v4.1-flash · effort high)…
advisor ▸ ... final review ...
agent ▸ done — 208 objects, 70,803 vertices, artwork-scene.json + artwork.obj exported
```

With strict mode on (the default), an agent that did substantive work without consulting the
advisor gets one more turn asking it to do so before delivering. On short reactive tasks where
the next action is dictated by tool output, the agent does not need to call it.

## How it works

```
agent about to write / stuck / finishing
   │  agent tool · subagent_type: "advisor"
   ▼
beforeToolCall hook
   serializes the transcript to <transcript>
   (system prompt + first request + recent turns + tool calls/results),
   truncated to the context budget
   │
   ▼
advisor sub-agent (no tools, maxTurns 1)
   │
   ▼
written advice → main model continues
```

- `<advisor>` guidance is appended to the system prompt so the model knows when to consult.
- Command Code's `agent` tool defaults `subagent_type` to `general`, so the hook auto-routes
  review-shaped delegations and strict-mode follow-ups to `advisor`; explicit `explore`, `plan`
  or other subagent types are never rerouted. Consultations always run in the foreground.
- The advisor agent is written to `<project>/.commandcode/agents/advisor.md` (marked
  `managedBy: commandcode-advisor-mod`) so `model` and `reasoningEffort` can be set per project;
  Command Code rescans agent files every turn. `/advisor off` removes the managed file.
- Strict mode's `onStop` hook nudges at most once per run when the run made substantive edits
  (or 10+ tool calls) without consulting the advisor.
- Project settings live in `~/.commandcode/advisor/projects/<project>/` as one small JSON file per
  setting, written atomically (temp + rename), so concurrent terminals never corrupt them. Old
  global `model` / `effort` / `strict` values are read as fallback defaults.
- If your project already has an unmanaged `.commandcode/agents/advisor.md`, the mod leaves it
  untouched and warns instead of overwriting it.

## Commands

| Command | Effect |
|---|---|
| `/advisor` | status for this project (on/off, model, effort, strict, agent file) |
| `/advisor on` / `/advisor off` | enable or disable the advisor for this project (default **off**) |
| `/advisor model <id>` | pin the advisor model for this project; `model default` clears it |
| `/advisor effort <low\|medium\|high\|xhigh\|max>` | thinking effort for this project; `effort default` clears it |
| `/advisor strict on\|off` | final-delivery check for this project (default **on**) |
| `/advisor ask <question>` | ask the main model to consult the advisor about something now |

## Flags

`--mod-option name=value`

| Flag | Default | Meaning |
|---|---|---|
| `advisorModel` | `inherit session model` | Model id for the advisor sub-agent |
| `advisorEffort` | `model default` | Thinking effort: `low`, `medium`, `high`, `xhigh`, `max` |
| `advisorEnabled` | per-project setting | Force advisor on/off for this launch |
| `advisorStrict` | per-project setting (on) | Force the final-delivery check on/off |
| `advisorMaxContextChars` | `300000` | Character budget for the transcript sent to the advisor |

Flags override project settings for that launch only and are not persisted.

## Test

`test/with-advisor/` and `test/without-advisor/` are the two finished project folders from the 3D
test — open either `index.html` directly (file://, no server or network). Same prompt, same main
model (`z-ai/glm-5.3-flash`, effort high), same tooling; only the advisor differs (with:
`deepseek/deepseek-v4.1-flash` effort high, strict on).

The task: build a 3D modeling web app called **Forge 3D** (pure HTML/CSS/JS + local Three.js
r149), then use it to create a **Low-Poly Lighthouse Island Diorama** that loads by default and
still edits like a normal scene.

| Metric | Without advisor | With advisor |
|---|---:|---:|
| Result | success | success |
| Scene objects | 162 | 208 |
| Distinct scene types | 14 | 18 |
| OBJ vertices / faces | 52,706 / 57,278 | 70,803 / 54,166 |
| OBJ normals | 0 | 70,803 |
| Wall time | 33m57s | 43m45s (+29%) |
| Input tokens | 18,871,890 | 23,856,010 (+26%) |
| Output tokens | 119,192 | 141,014 (+18%) |
| Advisor calls | 0 | 2 (169,107 tokens) |

Both pass independent Playwright + Chromium (SwiftShader) checks: default scene displays
immediately, WebGL works, no `<img>` textures, zero network requests, zero console/page errors,
`artwork-scene.json` round-trips, `artwork.obj` has real vertex/face data, the editor still adds
and undoes geometry, 390×844 has no horizontal overflow, and a dirty `localStorage` still loads the
artwork.

The advisor's plan review caught concrete 3D/serialization traps before work started (stale
localStorage overwriting the default scene, equal-radius cylinders unable to make a tapered
tower, sRGB→linear vertex colors, fields needing to sync through
`serialize/validate/restore/duplicate`, Fog/ACES/camera framing); the final review checked the
result and led to targeted fixes. The without-advisor run also finished with a strong diorama —
the difference is in edge cases, polish and material/lighting depth, and it costs about 25–30%
more time and tokens. Single run per arm, not a benchmark.

## Develop

```bash
git clone https://github.com/DINOE-1/cmdc-advisor.git
cd cmdc-advisor

cmd mods add .        # install the local mod
# or run it straight from source:
cmd --mod ./index.ts
```

The two test apps have no build step: open `test/with-advisor/index.html` or
`test/without-advisor/index.html` in a browser.

## Publish

```bash
npm publish
```

Then add an entry to `mods/registry.json` in the public `CommandCodeAI/command-code` repo via a PR:

```json
{
	"name": "cmd-mod-advisor",
	"source": "cmd-mod-advisor",
	"npm": "cmd-mod-advisor",
	"description": "Advisor sub-agent preset: consult a stronger reviewer model with the full conversation, with /advisor model and /advisor effort controls.",
	"author": {"name": "DINOE", "github": "https://github.com/DINOE-1"},
	"kinds": ["command", "hook", "flag"],
	"tags": ["advisor", "subagent", "review"]
}
```
