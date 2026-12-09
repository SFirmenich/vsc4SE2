# Activity Format

An activity is a ZIP archive with `manifest.json` at the root. A single
container directory is also supported.

```text
activity.zip
|-- manifest.json
|-- theory/
|-- tasks/
|-- agent/
|   `-- instructions.md
|-- starter/
|   `-- Animal.ts
`-- signatures/
    |-- manifest.sig
    `-- evidence-public-key.jwk
```

## Manifest

```json
{
  "id": "poo-basico-01",
  "title": "Basic OOP",
  "description": "A practical introduction to classes and encapsulation.",
  "version": "1.0.0",
  "repository": {
    "eventServer": {
      "enabled": true,
      "baseUrl": "https://repo.example.edu",
      "ingestionToken": "vsc4e_ing_...",
      "publicSigningKeyUrl": "https://repo.example.edu/api/integration/student/event-signing-key/",
      "expectedSigningKeyId": "repo-local-2026-01",
      "expectedPublicKeySha256": "sha256",
      "publicSigningKey": {
        "kty": "OKP",
        "crv": "Ed25519",
        "kid": "repo-local-2026-01",
        "x": "base64url"
      },
      "requireReceipts": false
    }
  },
  "tasks": [
    {
      "id": "encapsulation",
      "title": "Apply encapsulation",
      "description": "Protect the internal state of Animal.",
      "file": "tasks/task1.md"
    }
  ]
}
```

`id`, `title`, and a non-empty `tasks` list are required. Each task requires an
`id` and `title`; identifiers must be unique.

`repository.eventServer` is optional. When present and `enabled` is true, the
student extension treats `baseUrl` as the Repository event server configured by
the teacher. `ingestionToken` authorizes event receipt creation for this
activity version only. `expectedSigningKeyId`, `expectedPublicKeySha256`, and
`publicSigningKey` pin the Repository signing key so later review can verify
receipts without trusting a URL modified in the student workspace. Activities
without this block remain valid and offline-compatible.

The student extension may keep a local
`.vsc4education/contributions/<studentId>/event-server-session.json` file while
syncing with the Repository event server. That file contains an operational
session token and is excluded from exported submissions.

## Import

The contents of `starter/` are copied into the `src/` directory of the selected
workspace folder. For example, `starter/Animal.ts` becomes `src/Animal.ts`,
where the student works.

Legacy activity packages that contain `starter/proyecto-base/` are still
accepted by the student extension for compatibility.

The full academic package is preserved inside `.vsc4education/`:

```text
student-project/
|-- AGENTS.md
|-- AGENTS.override.md
|-- CLAUDE.md
|-- src/
|-- package.json
`-- .vsc4education/
    |-- manifest.json
    |-- theory/
    |-- tasks/
    |-- agent/
    |   |-- instructions.md
    |   `-- instructions.master.md
    |-- starter/
    |-- signatures/
    |-- activity-configuration.json
    `-- contributions/
        |-- ana-001/
        |   |-- profile.json
        |   |-- state.json
        |   |-- events.jsonl
        |   |-- agent-interactions.jsonl
        |   |-- agent-evidence.jsonl
        |   `-- task-metadata/
        `-- juan-002/
```

`manifest.json`, `theory`, `tasks`, and `agent` are not copied directly to the
workspace root.

`AGENTS.md` is generated from the canonical instructions stored in
`agent/instructions.master.md`. Since Student 0.0.12 the extension also writes
`AGENTS.override.md` and `CLAUDE.md`: Codex reads `AGENTS.override.md` instead of `AGENTS.md`, so it receives an
identical copy, and Claude Code ignores `AGENTS.md` when a `CLAUDE.md` exists,
so `CLAUDE.md` imports it with `@AGENTS.md`.
The extension restores the three root files and `agent/instructions.md` if they
are modified or deleted while the extension is active.

The extension appends the technical contract required to record agent
interactions in JSONL format.

## Teacher-Only Assessment Material

Teacher source projects and teacher packages may contain private assessment
material:

```text
assessment/
|-- rubrics/
|   `-- <taskId>.yml
`-- solutions/
    `-- <taskId>.md
resources/
|-- assessment-rubric.schema.json
|-- auto-grading-prompt.md
`-- overall-review-template.md
```

For each manifest task ID, the teacher package should include one matching YAML
rubric and one matching official solution. This material is excluded from the
student activity ZIP. Public task acceptance criteria remain in
`manifest.tasks[*].acceptanceCriteria`.

`resources/` contains reusable teacher-side schemas and review templates. It is
included in teacher package ZIPs and excluded from student activity ZIPs.

See [Assessment rubric YAML](assessment-rubrics.md) for the YAML contract.

## Identity And Contributions

Before starting a task, the student must provide first name, last name, and an
institutional identifier. The normalized identifier is used as the contribution
directory name.

Each local VS Code installation stores the active contribution in
`workspaceState`. The extension only creates and updates state, events,
metadata, and conversations inside that contribution.

Changes detected inside another contribution generate a
`foreign_contribution_modified` event in the active student's contribution.

## Git Repository

On import:

- If no repository exists, the extension initializes one and creates the initial
  commit.
- If a repository exists without commits, the extension reuses it and creates
  its first commit.
- If history exists, the extension preserves it and records activity loading as
  a checkpoint.

When the workspace is opened later, no new load commit is created. The shared
configuration allows the extension to recover the repository mode and resume the
local contribution.

`signatures/evidence-public-key.jwk` contains the public RSA-OAEP-256 key used
by the student extension to encrypt event and agent evidence. Teacher packages
also contain `teacher-private/evidence-private-key.jwk`; student packages must
not contain that private key.

The `signatures/manifest.sig` file is preserved when present, but package
signature validation is separate from evidence encryption.

## Repository Import

`VSC4EducationRepository` imports this same activity ZIP format. It stores the
original archive, reads `manifest.json`, extracts activity and task metadata,
and associates the activity version with courses or groups.

Repository import requires `manifest.version` in addition to the base `id`,
`title`, and task requirements, because activity versions are the unit used to
match later submissions and compute comparisons.
