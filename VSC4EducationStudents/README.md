# Learning Activity Tracker - Student

Visual Studio Code extension for loading programming practices, managing tasks,
recording local evidence, automating Git commits, and generating file-based
context for AI assistants.

It does not use private APIs from Codex, Claude, or Copilot. Integration happens
through `AGENTS.md` and context files stored in `.vsc4education/`.

`AGENTS.md` is synchronized with the canonical activity instructions. While the
extension is active, any modification or deletion is automatically reverted.

## Development

Requirements:

- Node.js 22 or a version compatible with the current VS Code runtime.
- Git, optional.
- Visual Studio Code.

```powershell
npm install
npm run compile
```

Press `F5` and use the Command Palette in the Extension Development Host window.
You can also select the VSCode4Education icon in the Activity Bar to open the
student panel or load an activity from ZIP or URL.

## Quick Test

Generate the example ZIP:

```powershell
npm run example:zip
```

Then:

1. Run `Learning Activity: Load Activity from ZIP`.
2. Select `examples/poo-basico-01.zip`.
3. Select an empty folder as the working project.
4. Register first name, last name, and institutional identifier.
5. Open `Learning Activity: Open Student Panel`.
6. Start a task, edit files, and save them.
7. Finish the task and review your contribution and Git history.
8. Run `Learning Activity: Export Submission`.

Export records the corresponding event and creates a final Git checkpoint
immediately before generating the ZIP.

## Git Scenarios

Activity loading and reopening distinguish these cases:

1. **The folder does not contain a repository:** the extension runs `git init`
   and creates `Initial activity state`.
2. **The folder already contains a repository with history:** history is
   preserved and `Checkpoint: Activity loaded` is created.
3. **An already installed and versioned activity is opened:** the extension
   detects `.vsc4education/activity-manifest.json`, recovers the local
   contribution, and records a new session without creating another load commit.

A normal repository that does not contain an activity is not modified
automatically. To install an activity there, the load command must be run.

## Commands

- `Learning Activity: Load Activity from ZIP`
- `Learning Activity: Load Activity from URL`
- `Learning Activity: Open Student Panel`
- `Learning Activity: Register Student`
- `Learning Activity: Start Task`
- `Learning Activity: Finish Task`
- `Learning Activity: Export Submission`

## Configuration

- `learningActivity.heartbeatIntervalSeconds`: heartbeat interval, 30 seconds by
  default.
- `learningActivity.autoOpenPanelAfterLoad`: opens the panel after import.
- `learningActivity.enableGitIntegration`: enables automatic commits.
- `learningActivity.trackTextChanges`: records edit metadata.
- `learningActivity.trackTerminalOpen`: records integrated terminal openings.

## Imported Project Structure

The student project lives at the root:

- `src/` and the rest of the starter.
- `AGENTS.md`, with pedagogical restrictions for AI agents.

The shared academic package is isolated in:

- `.vsc4education/manifest.json`
- `.vsc4education/theory/`
- `.vsc4education/tasks/`
- `.vsc4education/agent/`
- `.vsc4education/agent/instructions.master.md`
- `.vsc4education/starter/`
- `.vsc4education/signatures/`
- `.vsc4education/activity-manifest.json`
- `.vsc4education/activity-configuration.json`

`activity-configuration.json` indicates whether Git is disabled and whether the
repository was created by the extension or already existed.

Each student has an independent space:

```text
.vsc4education/contributions/<studentId>/
|-- profile.json
|-- state.json
|-- events.jsonl
|-- agent-interactions.jsonl
|-- AGENTS.generated.md
|-- current-task.json
`-- task-metadata/
```

The active identity is stored in `workspaceState`, not in a shared repository
marker. A VS Code installation is bound to one student for that workspace.

## Agent Interactions

The extension appends a contract to the activity instructions asking agents to
record the conversation in
`.vsc4education/contributions/<studentId>/agent-interactions.jsonl`.

Each line has one of these formats:

```json
{"timestamp":"2026-06-11T12:00:00.000Z","actor":"student","message":"Message"}
{"timestamp":"2026-06-11T12:00:01.000Z","actor":"agent","agent":"copilot","message":"Response"}
```

For agent entries, `agent` must be `chatGPT`, `claude`, or `copilot`. This log
depends on the agent following the instructions; the extension does not read
conversations through private APIs.

To create an activity from scratch, see the
[complete activity authoring guide](../docs/activity-authoring-guide.md).

Specialized documentation:

- [Central documentation](../docs/README.md)
- [General documentation and extension specification](../docs/project-and-extensions-spec.md)
- [Activity format](../docs/activity-format.md)
- [Events and evidence](../docs/events.md)
- [Security and limitations](../docs/security-limitations.md)


## Available activities in code-server

When code-server opens `/home/coder/project` as its single folder, the extension
opens an **Available activities** tab. It recursively discovers imported activities
by `.vsc4education/activity-manifest.json`, displaying their titles and relative
paths. Selecting a result uses the same validation and opening flow as **Open
existing activity**, without extracting or downloading it again.

Use **Refresh** to rescan, or **Load ZIP** / **Load from URL** to import another
activity. The tab reports empty results, unreadable entries and search errors.
Git, dependency and metadata directories are skipped, and symbolic links are not
followed. Closing the tab cancels its current scan. The extension does not modify
activities while discovering them.

The tab does not open automatically inside an individual activity. It can be
reopened using **Learning Activity: Available activities** from the command palette
or the corresponding button in the Student sidebar.
