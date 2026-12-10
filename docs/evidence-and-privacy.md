# Evidence, integrity and privacy

This document describes, for release **v0.1.0** (Teacher extension 0.1.1, Student extension 0.0.12, Repository 0.1.0), what VSCode4Education records, what a submission contains, how the evidence is protected, what the integrity checks can and cannot detect, and how students can access their data. It complements [security-limitations.md](security-limitations.md).

> VSCode4Education is not a proctoring or forensic tool. The evidence is recorded on a machine the student controls. Neither a valid hash chain nor valid Repository receipts prove that a log is complete or that the student wrote the code. High-stakes use requires external verification and institutional procedures.

## 1. When recording happens

The Student extension records events only in a VS Code window opened on a valid activity workspace, and only while the extension is active. It records nothing in other windows or in other applications.

Text changes (`file_changed`) are always recorded: they have no setting. Students can change these settings at any time:

| Setting | Default | Effect |
| --- | --- | --- |
| `learningActivity.trackTerminalOpen` | `true` | When `false`, `terminal_opened` events are not recorded |
| `learningActivity.trackTerminalCommands` | `true` | When `false`, terminal commands are not recorded (`terminal_shell_integration_activated`, `terminal_command_started` and `terminal_command_finished`) |
| `learningActivity.enableGitIntegration` | `true` | When `false`, the extension does not create Git checkpoints |
| `learningActivity.heartbeatIntervalSeconds` | `30` | Interval between `heartbeat` events |

Turning either terminal tracking setting off or on while an activity workspace is open is recorded as a `tracking_setting_changed` event. In addition, every `student_registered` and `student_session_started` event records the values of both settings, so a change made while the extension was not running shows up at the next session start. Changes to the Git and heartbeat settings are not logged. Version 0.1.0 shows no recording notice when an activity is imported, has no recording indicator, and offers no general pause. Before distributing an activity, instructors must therefore tell students what is recorded, why, who can access it and for how long.

## 2. Recorded events

Each event has `id`, `studentId`, `timestamp` (from the student's local clock), `event`, an optional `taskId`, `data`, `previousHash` and `hash`. The event is encrypted as a whole (section 4). Only the envelope fields `id`, `schema`, `keyId` and `hash` remain in clear.

| Event | Recorded when | Main data |
| --- | --- | --- |
| `activity_loaded` | the activity is loaded into the workspace | — |
| `student_registered` | a student registers in the workspace | display name, contribution id, values of the terminal tracking settings (`trackingSettings`) |
| `student_session_started`, `student_session_closed` | a work session starts or is closed | on start, values of the terminal tracking settings (`trackingSettings`) |
| `task_started`, `task_finished` | the student starts or finishes a task | task identifier |
| `file_changed` | a document inside the workspace changes | relative file path, `changeCount` (number of VS Code change operations in one callback, **not** characters or lines), `lines` (affected line ranges). The inserted text is **never** recorded. |
| `file_saved`, `file_created`, `file_deleted`, `active_editor_changed` | the corresponding editor or file-system action | relative file path |
| `terminal_opened` | a terminal is opened | terminal name only |
| `terminal_shell_integration_activated` | VS Code shell integration becomes active in a terminal (once per terminal) | terminal name. Without this event, the commands run in that terminal could not be observed. |
| `terminal_command_started`, `terminal_command_finished` | a command starts or ends in a terminal with shell integration | terminal name, execution id, command line (at most 500 characters), working directory relative to the workspace (only a flag when outside it), exit code and duration. When a command fails or its exit code is unknown, also the last 20 lines (at most 2,000 characters) of its output. The output of successful commands is **never** recorded. Workspace and home paths are shortened and common secrets (password, token and API-key values, credentials in URLs, `Authorization` headers, well-known token formats) are masked, on a best-effort basis. |
| `heartbeat` | periodically, while the workspace is open | — |
| `foreign_contribution_modified` | a file in another student's contribution folder is modified | event, file, affected contribution |
| `agents_file_restored` | the extension restores a modified or deleted `AGENTS.md`, `AGENTS.override.md` or `CLAUDE.md` (one event per file) | — |
| `tracking_setting_changed` | a terminal tracking setting is turned off or on | setting name and new value |
| `submission_exported` | the submission is exported | — |
| `event_server_receipt` | online mode: the Repository returns a receipt | anchored event id and hash, server reception time, signing key id, signature, receipt |

Files under `node_modules/`, `.git/`, `dist/` and `out/`, and the extension's own internal files, do not generate events. For the exact definitions, see [events.md](events.md).

## 3. Contents of a submission ZIP

The submission ZIP contains the **whole activity workspace folder**. The only exclusion is `event-server-session.json`, which holds the session token for the event server. The ZIP therefore includes:

- the project files, the root `AGENTS.md`, `AGENTS.override.md` and `CLAUDE.md` and **any other file the student placed in the folder** (including, for example, `node_modules/` or build outputs, if present);
- `.git/`, the full local Git history, when Git is used;
- `.vsc4education/`, with the activity material (`activity-manifest.json`, `activity-configuration.json`, `theory/`, `tasks/`, `agent/`, `starter/`, `signatures/`) and one folder per student, `contributions/<contributionId>/`, containing:

| File | Content | Readable by the student? |
| --- | --- | --- |
| `profile.json` | institutional identifier, first and last name, display name, contribution id, registration time | yes |
| `state.json`, `current-task.json`, `task-metadata/` | task progress and chain state | yes |
| `events.jsonl` | encrypted events (section 2) | no (encrypted for the teacher) |
| `agent-interactions.jsonl` | exchanges written by AI agents that follow `AGENTS.md` (self-reported, possibly incomplete or edited) | yes (clear text) |
| `agent-evidence.jsonl`, `agent-evidence-state.json` | encrypted copy of the valid rows of `agent-interactions.jsonl` | no |
| `AGENTS.generated.md` | generated agent instructions | yes |

A submission is **not anonymised**. Encryption covers only the event payloads and the agent-evidence copy. Identity, code, Git history and agent self-reports are in clear. Students should keep only activity files in the workspace folder.

## 4. Cryptography and keys

- **Activity key pair.** The Teacher extension generates an RSA-3072 key pair per activity. The "Generate signatures" button and the export step both call it. The public JWK is stored in the student package (`signatures/evidence-public-key.jwk`). The private JWK is stored **unencrypted** in the teacher package (`teacher-private/evidence-private-key.jwk`), so the teacher package must be stored with restricted access and never distributed.
- **Event encryption.** Each event is encrypted with a fresh AES-256-GCM key. That key is wrapped with RSA-OAEP using SHA-256 (`alg: RSA-OAEP-256+A256GCM`). Encryption provides confidentiality only. Because the public key is distributed with the activity, anyone can create entries that decrypt correctly, so encryption does not authenticate the producer of an event.
- **Hash chain.** `hash = SHA-256(previousHash + canonicalJSON(event without hash))`, computed over the **plaintext** event. The hash is stored **in clear** in the envelope, so the content of predictable events (for example heartbeats) could be confirmed by guessing.
- **`signatures/hashes.json`.** This file is an **unsigned** list of SHA-256 file hashes (`"signed": false`), written at export. Despite the directory name, it is not a digital signature.
- **Repository receipts.** The Repository signs receipts with a separate Ed25519 key. Its public key, optionally with a fingerprint, is pinned in the activity manifest (`repository.eventServer`).

## 5. Threat model

| Situation | Offline (local chain) | Online (with Repository) |
| --- | --- | --- |
| An entry followed by other entries is edited or removed | Detected (the chain breaks) | Detected |
| Entries at the end of the log are removed | Not detected | Detected if the removed part contains an event received by the server |
| A complete log is regenerated by a modified or scripted client | Not detected | Detected for the history received by the server; not detected if events are fabricated while working |
| The local clock is changed | Not detected | Server reception times bound the received events |
| Terminal tracking turned off in the settings | Logged (the change, and the values at each session start) | Logged |
| Extension inactive, work outside VS Code or on another device | Not detected | Not detected |
| Commands run in a terminal without shell integration (for example `cmd.exe`) | Not detected | Not detected |
| Agent conversations omitted or edited | Not detected | Not detected |

## 6. Online anchoring

When the activity enables the event server, the Student extension sends the Repository, for each **eligible** event, its `id`, client `timestamp`, `previousHash`, `hash` and the SHA-256 digest of the encrypted envelope. It never sends the decrypted content. The eligible events are:

- `student_registered`, `student_session_started`, `task_started`, `task_finished`, `active_editor_changed`, `submission_exported`;
- one randomly chosen `heartbeat` in every window of 30 heartbeats.

The Repository stores each received event with its own reception time, keeps the last received hash of each session, and returns an Ed25519-signed receipt. The Student extension appends the receipt to the local log as an `event_server_receipt` event.

- **Repository check.** Each hash commits to all preceding events. The Repository's integrity view therefore checks that the last hash received in each session appears in the submitted chain ("Hash chain match"). "Partial" means that not every event was received, which is expected given the anchoring policy.
- **Teacher extension check.** The Teacher extension verifies receipt signatures against the pinned key. It does not contact the Repository and, in v0.1.0, does not check that the anchored hashes belong to the submitted chain.
- **Caveats for v0.1.0.**
  - The online guarantees assume a Repository secured beyond the development configuration.
  - In that development configuration, the receipt-signing key is stored in the media directory, which Django serves while `DEBUG` is enabled.
  - Ingestion tokens travel inside the student activity ZIP and have no expiry by default.

  See the README section "Production deployment".

## 7. Student access to their own data

- **Students can read:** their project, Git history, `AGENTS.md`, `agent-interactions.jsonl`, `profile.json` and the task-state files.
- **Students cannot read:** the payloads of `events.jsonl` and `agent-evidence.jsonl`, which only the holder of the activity private key can decrypt.
- **Readable copy:** a student who needs a readable copy of their events, for example in response to a data-access request under the GDPR, must obtain it from the teacher through a procedure defined by the institution, which acts as data controller. A student-readable evidence export is planned for a future release.

## 8. Storage and retention

| Location | What is stored | Retention in v0.1.0 |
| --- | --- | --- |
| Student machine | the activity workspace, including all evidence | until the student deletes it |
| Teacher machine | teacher package (with the private key), submission ZIPs, review workspaces, feedback (stored outside the submissions) | until the teacher deletes them |
| Repository | original ZIP files in `MEDIA_ROOT` (default `backend/media`, configurable with `VSC4EDU_REPOSITORY_MEDIA_ROOT`); derived records, event receipts and session records in SQLite (configurable with `VSC4EDU_REPOSITORY_DB`) | no automatic deletion |

No retention period is enforced automatically. Evidence should be kept only as long as grading, feedback and academic quality assurance require, and then deleted or anonymised according to institutional policy.

## 9. Recommendations for institutions

1. Inform students before distributing an activity: what is recorded, why, who can access it, for how long, and whether online mode is used.
2. Keep teacher packages, which contain the private key, in restricted storage. Never distribute them.
3. Ask students to keep only activity files in the workspace folder, because the whole folder is exported.
4. Define access, retention and deletion procedures. Obtain ethics approval and informed consent before any research use.
5. Tell students that terminal commands, and the last lines of output of failed commands, are recorded, and ask them not to type passwords or keys in commands: masking is best-effort.
6. Do not use the evidence, the integrity checks or the exploratory indicators ([metrics-v2.md](metrics-v2.md)) to decide misconduct without external verification.
