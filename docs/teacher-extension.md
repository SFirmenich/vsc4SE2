# Learning Activity Tracker - Teacher

## General Idea

**Learning Activity Tracker - Teacher** is a VS Code extension designed to help
teachers turn a learning practice into a structured, reusable package that tools
can review.

The central idea is that an activity is not just an assignment statement, but a
small project made of:

- a manifest with the activity identity;
- ordered tasks with dependencies;
- Markdown files with theory and task statements;
- a starter project for the student;
- instructions for AI agents;
- private per-task assessment rubrics and official solutions;
- enough metadata to validate and export the package.

These packages are meant to be consumed by **Learning Activity Tracker -
Student**, which uses them as the working base for students.

## Learning Packages

A learning package represents a teaching practice as a ZIP archive. Its main
structure is:

```text
manifest.json
theory/
tasks/
agent/instructions.md
starter/
signatures/
```

Teacher source projects and teacher packages also contain private assessment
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

`assessment/` and `resources/` are excluded from the student activity ZIP.

`manifest.json` describes the activity: identifier, title, description, version,
type, and task list. Each task may have an associated Markdown file,
dependencies, acceptance criteria, and expected evidence.

The directories serve different purposes:

- `tasks/`: task statements.
- `theory/`: supporting theoretical material.
- `imports/theory/` and `imports/practice/`: local source material used while
  adapting previous activities into the canonical files.
- `starter/`: initial source files copied into the student's `src/` folder.
- `agent/`: pedagogical instructions for AI agents.
- `assessment/rubrics/`: private YAML scoring criteria per task.
- `assessment/solutions/`: official solutions per task.
- `resources/assessment-rubric.schema.json`: schema for authoring and validating
  rubric YAML.
- `resources/auto-grading-prompt.md`: reusable prompt for teacher-side assisted
  grading.
- `resources/overall-review-template.md`: required Markdown structure for
  proposed review output.
- `rubrics/`: legacy evaluation criteria.
- `signatures/`: hashes or other integrity metadata, without claiming a digital
  signature when no real signature exists.

The package is intended to be portable, validatable, and explicit enough for
different tools to understand its structure.

## Teacher Workflow

The teacher extension works on a directory opened in VS Code. That directory is
the activity source of truth: files are edited as normal files and the teacher
panel interprets them to show activity state.

New activity projects also include a root `AGENTS.md` for authoring support.
It describes the project structure and tells coding agents how to use
`imports/` as source material when the teacher asks to update `tasks/`,
`theory/`, or other canonical activity files. The root `AGENTS.md` and
`imports/` are local authoring aids and are excluded from the exported student
activity ZIP. The export also leaves out the other instruction and
configuration files that the teacher's own coding agents may use at the project
root: `AGENTS.override.md`, `CLAUDE.md`, `CLAUDE.local.md`, `.claude/`, and
`.codex/`. The student extension generates its own `AGENTS.md`,
`AGENTS.override.md`, and `CLAUDE.md` for each student.

The main command is:

```text
Learning Activity Teacher: Open Teacher Panel
```

From that panel, the teacher can:

- initialize an activity if the project does not yet contain `manifest.json`;
- view the general activity state;
- create new `task-N` tasks;
- automatically detect manually created `tasks/task-N.md` files;
- register detected tasks in `manifest.json`;
- open the manifest, tasks, theory, assessment rubrics, solutions, and instructions in the normal
  editor;
- validate the structure before export;
- export a ZIP compatible with the student extension.

The extension avoids imposing a closed editor. The teacher can work directly on
Markdown, JSON, and the starter project, while the panel provides a summary view
and supporting actions.

## Validation And Export

Before export, the extension validates items such as:

- existence and syntax of `manifest.json`;
- valid and unique identifiers;
- non-empty task list;
- referenced Markdown files;
- missing or circular dependencies;
- existence of the starter project;
- existence of agent instructions;
- invalid per-task assessment rubrics or missing official solutions;
- paths that escape the package;
- discouraged directories such as `node_modules`, `.git`, `dist`, or `out`.

Export generates a ZIP with `manifest.json` at the root and excludes temporary
or discouraged files. If SHA-256 hashes are generated, they are presented as
local integrity evidence, not as digital signatures.

## Submission Review

In addition to creating packages, the extension can import ZIP submissions
generated by students. A submission may include:

- the student's final project;
- `.vsc4education` metadata;
- per-student contributions;
- work events;
- AI-agent interactions;
- task state;
- a Git repository.

The extension asks the teacher to select an inspection folder, extracts the
submission into a uniquely named subfolder there, and adds the imported project
to the current VS Code workspace for file review. It does not execute student
code or install dependencies. All imported content is treated as untrusted.

The review panel can inspect:

- associated activity;
- students and contributions;
- event timeline;
- task state;
- commits and modified files;
- read-only Git diffs;
- agent interactions;
- hash-chain integrity;
- rubric and teacher feedback.

## Integrity And Evidence

Submissions may contain events chained with hashes. The extension can recompute
the chain to detect local modifications, invalid JSON entries, or broken
`previousHash` links.

A valid chain indicates local internal consistency, but it does not guarantee
authorship, completeness, or absolute authenticity. The extension presents this
data as support for teacher review, not as forensic proof or automatic grading.

## Feedback And Rubrics

Teacher review can connect rubric criteria with evidence such as:

- commits;
- events;
- files;
- agent interactions.

Feedback is stored outside the imported submission, in a separate reviews
directory. This avoids modifying the student's original work and allows feedback
to be exported as JSON or ZIP.

## Scope

The extension supports a complete pedagogical flow:

1. Design a structured practice.
2. Turn it into a portable package.
3. Deliver it to students through the student extension.
4. Receive submissions with work traces.
5. Review evidence, progress, Git, and agent interactions.
6. Provide feedback connected with rubrics.

The extension does not replace teacher judgment. It organizes information,
detects structural problems, and makes review easier, but final evaluation still
depends on the teacher.
