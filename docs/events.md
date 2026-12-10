# Event Model

Events are stored as encrypted JSON Lines in
`.vsc4education/contributions/<studentId>/events.jsonl`. Each student has an
independent hash chain. The student package contains the public evidence key;
the teacher package contains the matching private key.

```json
{
  "id": "uuid",
  "schema": "vsc4e.event.encrypted.v1",
  "keyId": "vsc4e-key-id",
  "data": {
    "encrypted": true,
    "alg": "RSA-OAEP-256+A256GCM",
    "iv": "base64",
    "encryptedKey": "base64",
    "ciphertext": "base64",
    "tag": "base64"
  },
  "hash": "current-hash"
}
```

After decrypting `data`, the logical event contains `studentId`, `timestamp`,
`event`, `taskId`, event `data`, and `previousHash`. The stored `hash` is
calculated from that decrypted logical event:

```text
SHA256((previousHash or "") + canonicalJson(event without hash))
```

Canonical JSON recursively sorts keys. The first decrypted event uses
`previousHash: null`. Consumers without the teacher private key can parse the
encrypted envelopes but cannot verify the logical hash chain or calculate
event-based metrics.

## MVP Events

- `activity_loaded`
- `student_registered`
- `student_session_started`
- `task_started`
- `task_finished`
- `active_editor_changed`
- `file_changed`
- `file_saved`
- `file_created`
- `file_deleted`
- `terminal_opened`
- `terminal_shell_integration_activated` (Student 0.0.11 and later)
- `terminal_command_started` (Student 0.0.11 and later)
- `terminal_command_finished` (Student 0.0.11 and later)
- `heartbeat`
- `submission_exported`
- `event_server_receipt`
- `agents_file_restored` (`file`: `AGENTS.md`; from Student 0.0.12 also
  `AGENTS.override.md` or `CLAUDE.md`, one event per restored file)
- `tracking_setting_changed` (Student 0.0.12 and later; see Tracking Settings)
- `foreign_contribution_modified`

Before export, `submission_exported` is appended to the log and then the final
Git checkpoint is created. Automatic tracking and heartbeat events are paused
while the ZIP is being created.

## Terminal Commands

From Student 0.0.11, the student extension records the commands run in VS Code
integrated terminals through the VS Code shell integration API, while the
`learningActivity.trackTerminalCommands` setting is enabled (the default).
`terminal_opened` keeps its previous meaning and data (`name` only).

- `terminal_shell_integration_activated` is recorded once per terminal when shell
  integration becomes active. A `terminal_opened` event without it means that
  the commands of that terminal could not be observed.
- `terminal_command_started` and `terminal_command_finished` share an
  `executionId`.

```json
{
  "event": "terminal_command_finished",
  "data": {
    "executionId": "uuid",
    "terminal": "zsh",
    "commandLine": "python3 ./src/main.py",
    "commandLineConfidence": "high",
    "exitCode": 1,
    "durationMs": 2140,
    "outputTail": "Traceback (most recent call last):\n  File \"./src/main.py\", line 3, in <module>\nZeroDivisionError: division by zero",
    "outputTailLines": 3,
    "outputTailTruncated": false
  }
}
```

| Field | Events | Meaning |
| --- | --- | --- |
| `executionId` | started, finished | Links the start and the end of one command. |
| `terminal` | all three | Terminal name. |
| `commandLine` | started, finished | Command line as reported by the shell, at most 500 characters. |
| `commandLineConfidence` | started, finished | `high` when the shell reported the command line, `medium` or `low` when VS Code read it from the terminal buffer. |
| `commandLineTruncated` | started, finished | Present and `true` when the command line was cut. |
| `cwd` | started | Working directory relative to the workspace (`.` for the root). |
| `cwdOutsideWorkspace` | started | Present and `true` when the command ran outside the workspace; the path is not recorded. |
| `exitCode` | finished | Exit code reported by the shell, or `null` when unknown (for example, interrupted). |
| `durationMs` | finished | Time between start and end. |
| `outputTail`, `outputTailLines`, `outputTailTruncated` | finished | Only when `exitCode` is not `0`: the last 20 lines (at most 2,000 characters) of the command's output, and whether earlier output was dropped. |

Before storing a command line or an output tail, the extension removes terminal
escape sequences, replaces the workspace path with `.` and the home directory
with `~`, and masks common secrets (password, token and API-key assignments and
flags, credentials in URLs, `Authorization` headers and well-known token
formats). Masking is best-effort. The output of commands that exit with `0` is
never stored.

Commands are not observable in terminals without shell integration (for
example `cmd.exe`, or when `terminal.integrated.shellIntegration.enabled` is
off), in terminals outside VS Code, or when another extension runs a program
without a terminal. Input typed into a running program, such as an interactive
Python session, is not recorded command by command.

## Tracking Settings

From Student 0.0.12, text-change tracking (`file_changed`) has no setting and
cannot be turned off; Student 0.0.11 and earlier had a
`learningActivity.trackTextChanges` setting. Students can still turn off
terminal tracking with two settings, both enabled by default:

- `learningActivity.trackTerminalOpen`: `terminal_opened` events;
- `learningActivity.trackTerminalCommands`: `terminal_shell_integration_activated`,
  `terminal_command_started` and `terminal_command_finished` events.

Turning either setting off or on while an activity workspace is open records a
`tracking_setting_changed` event with the effective value:

```json
{
  "event": "tracking_setting_changed",
  "data": { "setting": "trackTerminalCommands", "enabled": false }
}
```

Every `student_registered` and `student_session_started` event also records the
values in force at that moment, so a change made while the extension was not
running shows up at the next session start:

```json
{
  "event": "student_session_started",
  "data": {
    "reason": "workspace_opened",
    "trackingSettings": { "trackTerminalOpen": true, "trackTerminalCommands": false }
  }
}
```

The field is absent in events recorded by Student 0.0.11 and earlier. Like any
other event, these records are written by the student's extension on the
student's machine, so they are subject to the same limits as the rest of the log.

## Repository Event Receipts

Activities may optionally configure a Repository event server in
`manifest.repository.eventServer`. When enabled and reachable, the student
extension sends selected encrypted event envelope hashes to the configured
Repository. The Repository records server receipt time and returns a signed
receipt. The student extension then appends an encrypted `event_server_receipt`
event to the same `events.jsonl` chain.

The student extension attempts Repository anchoring for these events:

- `student_registered`
- `student_session_started`
- `task_started`
- `task_finished`
- `active_editor_changed`
- `submission_exported`

Heartbeat anchoring is sampled instead of mirrored completely. For each
contribution, the extension keeps a rolling 30-heartbeat window and randomly
selects one heartbeat position in that window for Repository anchoring. This
keeps periodic liveness evidence without duplicating every local heartbeat on
the server.

The logical receipt event uses this shape:

```json
{
  "event": "event_server_receipt",
  "data": {
    "anchoredEventId": "uuid",
    "anchoredEventHash": "sha256",
    "repositoryBaseUrl": "https://repo.example.edu",
    "serverReceivedAt": "2026-07-24T11:19:04Z",
    "signingKeyId": "repo-local-2026-01",
    "receiptSignature": "base64",
    "receiptPayloadHash": "sha256",
    "receipt": {
      "payload": {
        "schema": "vsc4e.event.receipt.v1",
        "activityId": "poo-basico-01",
        "version": "1.0.0",
        "studentId": "ana-001",
        "contributionId": "ana-001",
        "clientSessionId": "uuid",
        "eventId": "uuid",
        "eventHash": "sha256",
        "previousHash": "sha256-or-null",
        "clientTimestamp": "2026-07-24T11:19:00Z",
        "envelopeSha256": "sha256",
        "sequence": 1,
        "serverReceivedAt": "2026-07-24T11:19:04Z"
      },
      "signature": "base64",
      "signingKeyId": "repo-local-2026-01"
    }
  }
}
```

Receipts are review signals. A valid receipt proves that the configured
Repository signed that receipt payload with its private signing key. It does
not prove authorship, intent, or that every local event was observed by the
server.

## Agent Conversations

Conversations are not part of `events.jsonl`. They are stored separately in
`.vsc4education/contributions/<studentId>/agent-interactions.jsonl`:

```json
{"timestamp":"ISO-8601","actor":"student","message":"..."}
{"timestamp":"ISO-8601","actor":"agent","agent":"claude","message":"..."}
```

Supported providers are `chatGPT`, `claude`, and `copilot`.

The student extension mirrors complete rows from `agent-interactions.jsonl` into
encrypted evidence:

```text
.vsc4education/contributions/<studentId>/agent-evidence.jsonl
```

Each `agent-evidence.jsonl` row uses schema
`vsc4e.agent-evidence.encrypted.v1`, records the source line and a hash of the
clear row, and encrypts the original interaction row with the activity public
key. Student submissions include both `agent-interactions.jsonl` and
`agent-evidence.jsonl`.

Text-change events record counts and line ranges, not the edited content.
