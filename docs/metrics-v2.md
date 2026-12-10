# Metrics 2: definitions and limitations

> [!IMPORTANT]
> **Status: exploratory, unvalidated review aids.**
>
> - Metrics 2 scores help a teacher decide where to look in a student's recorded process. They are not measures of authorship, learning or agency, even where an index or a level has such a name.
> - They are not evidence of misconduct. Do not use them to grade, rank or sanction students.
> - No validation has been performed. The scores have not been compared with expert ratings, and they have not been tested on logs recorded under known conditions.
> - The thresholds are fixed values that the code itself labels provisional (`TS:73-103`, `PY:69-73`). Treat them as provisional. The weights and the inline constants were also chosen by the developers and have not been calibrated.
> - "Confidence" describes data coverage only. It says nothing about validity.
> - This document applies to release **v0.1.0**: Teacher extension 0.1.1, Repository 0.1.0, events produced by the Student extension 0.0.12, output schema **`metricsSchemaVersion` 2.0.0**. The Teacher and Repository implementations are not yet equivalent (Section 6).

## 1. Scope, version and sources

Metrics 2 is the second scoring engine for student submissions. For one student contribution it reads the decrypted event log, the agent-interaction log and the activity manifest. It returns atomic metrics ("atoms"), four indices with a confidence label and flags, a cross-index interpretation flag, and an executive summary.

| Item | Value |
| --- | --- |
| Release | v0.1.0 |
| Teacher implementation (TypeScript), "TS" | [`VSC4EducationTeacher/src/services/AgencyMetricsServiceV2.ts`](../VSC4EducationTeacher/src/services/AgencyMetricsServiceV2.ts); output types in [`src/types/AgencyMetricsV2.ts`](../VSC4EducationTeacher/src/types/AgencyMetricsV2.ts) |
| Repository implementation (Python), "PY" | [`VSC4EducationRepository/backend/core/services/submission_review_v2.py`](../VSC4EducationRepository/backend/core/services/submission_review_v2.py); per-activity aggregation in `activity_review_dashboard_v2.py` |
| Last commit that changed both engine files | `900d0da` |
| Output schema | `metricsSchemaVersion: "2.0.0"` (`AgencyMetricsV2.ts:58`, `PY:43`) |
| Teacher UI | "Metrics 2" tab of the submission review panels |
| Repository UI and API | "Metrics 2" tab of a submission; "Submission analysis 2" and "Dashboard 2" tabs of an activity version. `GET /api/submissions/{id}/review-v2/`, `GET /api/activity-versions/{id}/review-dashboard-v2/`, `GET /api/activity-versions/{id}/submission-analysis-v2/` (`views.py:219-229, 357-362`) |

`TS:n` means line n of the Teacher file and `PY:n` line n of the Repository file, as released in v0.1.0. Any change to either file requires a revision of this document.

Comments in both files refer to this document. **This document is the public reference for Metrics 2.** If it disagrees with the released code, the code is what ran, and this document should be corrected. When reporting a Metrics 2 number, name the implementation (Teacher or Repository) that produced it and the release.

Several output values are Spanish. This document uses the English UI labels:

| UI label | Output key | Name in code |
| --- | --- | --- |
| Traceability | `traceability` | Trazabilidad |
| Engagement | `engagement` | Compromiso / Proceso |
| Authorship | `authorship` | Autoria |
| Agent support | `agentSupport` | Soporte de Agentes |
| Executive summary | `summary` | Resumen ejecutivo |

Confidence values are `alta`, `media` and `limitada` (high, medium, limited). Summary levels are `muy alta`, `alta`, `media`, `baja` and `insuficiente` (very high, high, medium, low, insufficient). Engagement subdimensions are `presencia` (presence), `intensidad` (editing intensity), `alineacion` (alignment with expected tasks), `gestionProceso` (process management) and `validacion` (validation).

## 2. Inputs

### 2.1 Artifacts

| Artifact in the submission ZIP | Fields read | Used by |
| --- | --- | --- |
| `.vsc4education/contributions/<id>/events.jsonl`, decrypted with `teacher-private/evidence-private-key.jwk` (Teacher: teacher project; Repository: stored activity ZIP, `evidence_crypto.py:41-57`) | `event` (legacy `type` is read first), `timestamp`, `taskId`, `data.file` (a top-level `file` is read first), `data.changeCount`, `data.lines[].start/end`, `previousHash`, `hash` | Traceability, Engagement, Authorship, S2, S3 |
| `.vsc4education/contributions/<id>/agent-interactions.jsonl` | `timestamp`, `actor` (`student` or `agent`), `message`, optional `taskId`. Only the Teacher also checks `agent` (Section 6) | Agent support, interpretation flag |
| `.vsc4education/activity-manifest.json` | `tasks[*].file` | C12, C15 |

Not used: Git history, `state.json`, `task-metadata/`, `profile.json`, `agent-evidence.jsonl`, the content of event receipts, and file contents. Without the private key no event can be read, and every event-based atom takes its missing-data value.

### 2.2 Events

All events below are produced by the Student extension 0.0.12.

| Event | Produced when | Data used | Atoms |
| --- | --- | --- | --- |
| `file_changed` | each VS Code `onDidChangeTextDocument` callback for a workspace file (always recorded; Student 0.0.11 and earlier let students turn it off with `learningActivity.trackTextChanges`) | `data.file`; `data.changeCount = event.contentChanges.length`; `data.lines` = 1-based `{start, end}` of each **replaced** range (`TrackingService.ts:18-27`) | T1, T5, T6, C6-C14, C17, C18, C23, C28-C30, C35, A1-A7, A9, A10, S2, S3 |
| `file_saved` | `onDidSaveTextDocument` | `data.file` | T1, T5, T6, C16, C17, C19 |
| `file_created`, `file_deleted` | `onDidCreateFiles`, `onDidDeleteFiles` (operations made through VS Code) | `data.file` | T6, C32-C34 |
| `active_editor_changed` | the active editor changes | `data.file` | T8, A7-A10 |
| `task_started`, `task_finished` | the student starts or finishes a task (`LearningActivityService.ts:307, 351-359`) | `taskId` | T2, T5, C2, C18-C22, C35 |
| `task_completed` | not emitted by Student 0.0.12; treated as `task_finished` | `taskId` | as `task_finished` |
| `submission_exported` | start of a submission export (`LearningActivityService.ts:259-262`) | none | T3, T5, T6, C23-C25 |
| `agents_file_restored` | the extension restores `AGENTS.md`, `AGENTS.override.md` or `CLAUDE.md` (one event per file) | none | T7 |
| `heartbeat` | every 30 s by default, minimum 5 s (`HeartbeatService.ts:16-25`) | none | C1; end of unfinished tasks (C2); excluded from pauses and from C22 |
| any other event (`student_session_started`, `terminal_opened`, the `terminal_command_*` events, `event_server_receipt`, ...) | | none | T4, C1, pauses (T9, C5, C31), C22 |

Every action event (Section 2.3) also feeds the action counts C3, C4, C15, C21, C22, C24, C26 and C27. Each event carries the `taskId` of the task that is active when it is written, or `null` (`EventLogService.ts:94-102`). The `timestamp` is taken when the event is written inside a per-contribution queue, after the previous event has been encrypted and appended (`EventLogService.ts:83-106`, `ActivityStateService.ts:64-86`).

### 2.3 Common definitions

- **Work file**: a path that starts with `src/` after normalisation (`TS:732-738`, `PY:258-262`). The Student extension copies `starter/` into `src/` (`ActivityLoader.ts:90`). Atoms based on file events (`file_changed`, `file_saved`, `file_created`, `file_deleted`, `active_editor_changed`) only consider work files. The exceptions, which also count file events on other paths, are T5, T8, C3, C4 (TS only), C15, C21 (TS only), C22, C24, C27, and A7 and A10 in PY.
- **src change**: a `file_changed` event on a work file. `cc` is its `data.changeCount`, or its number of lines when `changeCount` is absent. `nl` is the number of distinct line numbers covered by its `data.lines` ranges (`TS:658-706`, `PY:220-245`).
- **Effective change**: a src change with `cc > 0` or `nl > 0`.
- **Action events**: `file_changed`, `file_saved`, `file_created`, `file_deleted`, `active_editor_changed`, `task_started`, `task_finished`, `task_completed`, `submission_exported` (`TS:49-59`, `PY:45-55`).
- **Observable minutes**: 3 × the number of distinct 3-minute clock windows (`floor(t / 180000 ms)`) that contain at least one timestamped action event (`TS:853-861`, `PY:402-403`).
- **Pauses**: gaps in minutes, rounded to 0.1, between consecutive timestamped events other than `heartbeat` (`TS:863-870`, `PY:379-381`).
- **Task duration**: for each `task_started`, the minutes until the first finish event of the same task at or after it. Without a finish, the minutes until the last timestamped event of that task, heartbeats included. Otherwise 0 (`TS:1098-1115`, `PY:370-377`).
- **Task starts and finishes**: TS counts only events with a `taskId`; PY counts every such event with a timestamp.

### 2.4 Normalisation functions

| Function | Definition | TS | PY |
| --- | --- | --- | --- |
| `round1(x)` | round to one decimal | 763-765 | 386-387 |
| `pct(n, d)` | `round1(100 × n / max(1, d))` | 820-822 | 392-393 |
| `ratio(n, d)` | `round1(n / max(1, d))` | 816-818 | 389-390 |
| `cap(v, F)` | `clamp(100 × v / F, 0, 100)`: 100 from `F` upwards | 828-830 | 405-408 |
| `band(v, L, H)` | `v < L`: `70 × v / max(L, 0.1)`; `L ≤ v ≤ H`: 100; `v > H`: `max(0, 100 - 60 × (v - H) / max(H, 1))` | 832-836 | 410-417 |
| `inv(v, F, Z)` | `v ≤ F`: 100; `v ≥ Z`: 0; otherwise `100 × (Z - v) / (Z - F)` | 838-842 | 424-429 |
| `decay(v, Z)` | `clamp(100 - 100 × v / Z, 0, 100)`. PY (`_inverse_percent`) returns 50 when `v` is missing | 844-846 | 419-422 |
| `CV(x)` | population standard deviation / mean; TS returns 0 when the mean is 0 | 786-795 | 832-836, 1004-1008 |
| `r(x, y)` | Pearson correlation. With zero variance TS returns 0, PY returns nothing and skips the file | 797-814 | 1038-1049 |

For example, `band(v, 0.1, 4)` (C6) is 100 between 0.1 and 4 events per minute and reaches 0 at about 10.7. `band(v, 0.5, 8)` (C17) reaches 0 at about 21.3.

## 3. Atomic metrics

Columns: inputs, computation, constants, weight inside the index, and the value produced when the inputs are missing. "Context" means the atom is shown, and sometimes flagged, but never scored. Where the implementations differ, the cell gives "TS / PY".

### 3.1 Traceability (T1-T9)

Index = mean(T1, T2, T3, T4, T5) (`TS:196`, `PY:541`).

| Id | Name | Inputs | Computation | Constants | Weight | Missing data |
| --- | --- | --- | --- | --- | --- | --- |
| T1 | Saving of modified files | src changes, saves of work files | `pct(files with a src change and at least one save, files with a src change)` (`TS:178`) | | 1/5 | 0 |
| T2 | Explicit task closure | task starts and finishes | TS: `100 × min(1, finishes / starts)` (`TS:179`). PY: `pct(finishes, starts)`, not capped, so it can exceed 100 (`PY:510`) | | 1/5 | 0 |
| T3 | Submission exists | `submission_exported` | 100 if there is at least one export, else 0 | | 1/5 | 0 |
| T4 | Hash-chain continuity | all decrypted events, in file order | `100 × clamp(1 - d / max(1, N), 0, 1)`; `d` = events whose `previousHash` differs from the `hash` of the preceding event (`TS:181, 1057-1063`) | | 1/5 | **100** when there are no events |
| T5 | Ordered sequence | all timestamped events | 25 points per milestone found in chained order: first `file_changed` (any path), first save at or after it, first finish at or after that, first export at or after that (`TS:1065-1071`) | | 1/5 | 0 |
| T6 | Changes after the last export | src changes, saves and creations of work files | count of those later than the last export | | context | 0 |
| T7 | Automatic restorations | `agents_file_restored` | count | | context | 0 |
| T8 | Protected-file sequences | timestamped events | `active_editor_changed` on a protected path, followed by a change, save, creation or deletion of the same path (or of no path) (`TS:1073-1096`) | window 10 min; patterns below | context | 0 |
| T9 | Large temporal discontinuities | pauses | count of pauses of at least 15 min | 15 min | context (TS: also lowers confidence) | 0 |

Protected paths (`TS:61-67`, `PY:57-63`): `AGENTS.md`, `AGENTS.override.md` and `CLAUDE.md` at the root; any path under `.vsc4education/`; `agent/instructions.md`; files named `state`, `events`, `agent-interactions`, `agent-evidence`, `agent-evidence-state` or `current-task` with extension `.json` or `.jsonl`; `AGENTS.generated.md`. PY strips every leading `.` and `/` from paths, so its `.vsc4education/` rule never matches (Section 6).

### 3.2 Engagement (C1-C35)

Index = 0.20 presence + 0.25 editing intensity + 0.20 alignment + 0.20 process management + 0.15 validation (`TS:328-336`, `PY:113-119, 668-674`). Each subdimension is the unweighted mean of its scored atoms. C1, C5, C15 and C23-C35 are context only.

**Presence** (`presencia`, 20 %)

| Id | Name | Inputs | Computation | Constants | Weight | Missing data |
| --- | --- | --- | --- | --- | --- | --- |
| C1 | Session span | all timestamped events, heartbeats included | minutes from the first to the last event | | context | 0 |
| C2 | Time inside tasks | task durations | `cap(sum of task minutes, 30)` | 30 min | 1/3 | 0 |
| C3 | Time with observable activity | observable minutes | `cap(observable minutes, 30)` | 30 min; 3-min windows | 1/3 | 0 |
| C4 | Effective activity ratio | action events, observable minutes | `cap(ratio(action events, observable minutes), 1.0)`. TS counts all action events; PY only those without a path or on a work file | 1.0 action per min | 1/3 | 0 |
| C5 | Temporal discontinuities | pauses | same count as T9 | 15 min | context | 0 |

**Editing intensity** (`intensidad`, 25 %)

| Id | Name | Inputs | Computation | Constants | Weight | Missing data |
| --- | --- | --- | --- | --- | --- | --- |
| C6 | Editing density | src changes, observable minutes | `band(ratio(src changes, observable minutes), 0.1, 4)` | band 0.1-4 per min | 1/6 | 0 |
| C7 | Effective changes | src changes | `pct(effective changes, src changes)` | | 1/6 | 0 |
| C8 | Change volume | `cc` | `cap(sum of cc, 30)` | 30 | 1/6 | 0 |
| C9 | Affected lines | `nl` | `cap(sum of nl, F)` | F = 30 / 40 | 1/6 | 0 |
| C10 | Unique lines | line numbers | `cap(distinct (file, line) pairs, 20)` | 20 | 1/6 | 0 |
| C11 | Line dispersion | line numbers | `cap(mean over files of (max line - min line + 1), F)` | F = 40 / 50 | 1/6 | 0 |

**Alignment with expected tasks** (`alineacion`, 20 %)

| Id | Name | Inputs | Computation | Constants | Weight | Missing data |
| --- | --- | --- | --- | --- | --- | --- |
| C12 | Coverage of expected files | `tasks[*].file` under `src/`, src changes | `pct(expected files with a src change, expected files)` | | 1/3 | no expected files: 50 / 55 |
| C13 | Concentration by file | src changes | `s = pct(changes in the most changed file, src changes)`. TS scores `s`; PY scores `100 - s`. **The two implementations score this atom in opposite directions** | | 1/3 | no changes: 0 / 100 |
| C14 | Functional zones | line numbers | `cap(distinct (file, floor(line / 50)) pairs, 4)` | 50-line blocks; 4 | 1/3 | 0 |
| C15 | Activity outside `src/` or not expected | action events | actions on paths outside `src/`, plus actions on work files not listed in `tasks[*].file` (when the list is not empty) | | context | 0 |

**Process management** (`gestionProceso`, 20 %)

| Id | Name | Inputs | Computation | Constants | Weight | Missing data |
| --- | --- | --- | --- | --- | --- | --- |
| C16 | Saves per task | saves of work files | `cap(mean saves per taskId, 3)`; saves without a task form one extra group | 3 | 1/7 | 0 |
| C17 | Changes per save | effective changes, saves | `band(ratio(effective changes, saves), 0.5, 8)` | band 0.5-8 | 1/7 | 0 |
| C18 | Latency to first change | task starts, src changes | `t` = smallest, over task starts, of the minutes to the first src change at or after the start (task ids equal, or one missing). TS `decay(t, 60)`; PY `decay(t, 30)` | 60 / 30 min | 1/7 | no start or no match: **100** / 50 |
| C19 | Latency to first save | task starts, saves | as C18 with saves. TS `decay(t, 60)`; PY `decay(t, 45)` | 60 / 45 min | 1/7 | **100** / 50 |
| C20 | Task-duration balance | task durations | `clamp(100 - 100 × CV(durations), 0, 100)`. PY first drops tasks of zero length | | 1/7 | fewer than 2 tasks: 50 / 100 |
| C21 | Activity per task | action events, task starts | TS: `pct(actions with a taskId, actions)`. PY: `pct(started task ids with at least one action, started task ids)`, which is 100 whenever a task was started, because `task_started` is itself an action | | 1/7 | TS 0; PY without starts: 100 if there is any action, else 0 |
| C22 | Off-task activity (inverted) | all non-heartbeat events at or after the first task start | `100 - pct(events without taskId, events)` | | 1/7 | no start: **100** |

**Submission** (context only; computed by TS only)

| Id | Name | Inputs | Computation | Constants | Weight | Missing data |
| --- | --- | --- | --- | --- | --- | --- |
| C23 | Last change to export latency | src changes, exports | `band(minutes from the last src change at or before the last export to that export, 1, 60)` | band 1-60 min | context | 0 |
| C24 | Activity between exports | action events | actions strictly between consecutive exports | | context | 0 |
| C25 | Number of exports | exports | count; not rescored, to avoid counting T3 twice | | context | 0 |

**Validation** (`validacion`, 15 %)

| Id | Name | Inputs | Computation | Constants | Weight | Missing data |
| --- | --- | --- | --- | --- | --- | --- |
| C26 | Test activity | action events on work files | `cap(actions on paths that match the test pattern, 3)` | 3 | 1/2 | 0 |
| C27 | Testing-task activity | action events | `cap(actions whose taskId contains test, prueba, testing, validacion or validation (any case), 3)` | 3 | 1/2 | 0 |

Test pattern (`TS:70`, `PY:65`): a `test/`, `tests/` or `__tests__/` directory, a `.test.<ext>` or `.spec.<ext>` file, or a `test_*.py` file. Because only work files count, tests outside `src/` are ignored.

**Editing and exploration patterns** (context only)

| Id | Name | Inputs | Computation | Constants | Weight | Missing data |
| --- | --- | --- | --- | --- | --- | --- |
| C28 | Sudden massive changes | src changes | count with `nl > 20` or `cc > 20` | 20 | context (flag) | 0 |
| C29 | Incremental editing index | effective changes | TS: per file, blocks separated by gaps over 30 s; `pct(blocks whose events all have cc ≤ 2, blocks)`. PY: all files together, gaps of 30 s or more; `pct(blocks whose summed nl ≤ 3, blocks)` | 30 s; 2 / 3 | context | 0 |
| C30 | Edit rhythm | src changes | mean number of changes per 1-minute clock window that contains changes | 1 min | context | 0 |
| C31 | Pauses between actions | pauses | TS: number of pauses (median, p90 and pauses over 5 min in the detail text). PY: median pause in minutes | | context | 0 |
| C32 | Files created | `file_created` on work files | count | | context | 0 |
| C33 | Alternative-version file names | `file_created` on work files | count of paths that match the variant pattern | pattern below | context (flag) | 0 |
| C34 | Files deleted | `file_deleted` on work files | count | | context | 0 |
| C35 | Changes after task closure | src changes, finishes | src changes later than a finish of the same `taskId` | | context (flag) | 0 |

Variant pattern (`TS:69`, `PY:64`): a name segment `copy`, `copia`, `backup`, `old`, `v` followed by digits, `final`, `prueba`, or a plain number, delimited by `.`, `_`, space or `-` (a `/` does not count), or by the start or end of the whole path.

### 3.3 Authorship (A1-A10)

The index is labelled "Authorship" in both user interfaces. **It does not measure authorship.** It summarises the size and timing of editor change callbacks, with the limitations listed in Section 5.

TS uses timestamped src changes with `cc > 0` ("sized"), and calls a sized change "small" when `cc ≤ 2` (`TS:433-436`). PY uses a unit size `u = nl` when `nl > 0`, else `cc` (`PY:893-894`), and calls any src change with `cc ≤ 2` small, including `cc = 0`.

| Id | Name | Inputs | Computation | Constants | Weight | Missing data |
| --- | --- | --- | --- | --- | --- | --- |
| A1 | "Typed fraction" | src changes | TS: `pct(sum of cc of small changes, sum of cc of sized changes)`. PY: `pct(sum of u of small changes, sum of u of all src changes)` | small: `cc ≤ 2` | 0.35 | **50 / 0** |
| A2 | "Largest paste event" | sized changes | `inv(largest event size, 2, 15)`; size = `cc` (TS) or `u` (PY) | 100 up to 2; 0 from 15 | 0.20 | **100** |
| A3 | Plausible typing cadence | small changes, per file | `pct(gaps between consecutive small changes of the same file that fall within 40-2000 ms, all such gaps)` | 40 ms; 2000 ms | 0.15 | 50 (no gaps) |
| A4 | Gradual file growth | sized changes per file (PY: all timestamped src changes) | for each file with at least 3 events, `r(event index, cumulative size)` clamped to [0, 1]; then `100 × mean`. Size = `cc` (TS) or `u` (PY) | 3 events | 0.10 | 50 |
| A5 | Revision of the same line | src changes | `pct((file, line) pairs touched by 2 or more changes, distinct pairs)` | | 0.10 | 0 |
| A6 | Refinement depth | timestamped src changes per file | blocks per file = 1 + number of gaps over 2 min. TS `cap(mean over files, 4)`; PY `cap(maximum over files, 4)` | 2 min; 4 | 0.10 | 0 |
| A7 | Read-edit alternation | `active_editor_changed`, `file_changed` | editor activations followed by a change of the same file within `W` | TS: 10 min, work files; PY: 5 min, any file | context | 0 |
| A8 | Files consulted | `active_editor_changed` on work files | distinct files | | context | 0 |
| A9 | Consulted / modified ratio | A8, files with src changes | `ratio(A8, files with a src change)` | | context | 0 |
| A10 | Reopening modified files | `active_editor_changed`, `file_changed` | activations of an already changed file, coming from a different file | TS: work files; PY: any file | context | 0 |

Two flags complement these atoms, the largest-event flag and the regular-cadence flag (Section 4.5).

### 3.4 Agent support (S1-S4)

| Id | Name | Inputs | Computation | Constants | Weight | Missing data |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | Conversational initiative | interaction rows | group rows by `taskId` (rows without one form one group); per group, student characters / (student + agent characters); `100 × mean` | | 0.45 | 0 |
| S2 | Suggestion to change latency | agent rows, src changes | for each agent row, minutes to the next src change at or after it; median | tasks match: TS when equal or either id is missing; PY only when both are present and equal | context | TS 0 / PY `null` |
| S3 | Agent-support coverage of changes | agent rows, src changes | `pct(src changes preceded by an agent row within 10 min, src changes)` | TS: `message ≤ change ≤ message + 10 min`, ids equal or either missing. PY: `change - 10 min ≤ message < change`, ids present and equal; changes without a `taskId` stay in the denominator | 0.55 | 0 |
| S4 | Similarity between agent output and final code | | **Not implemented** in either engine (`TS:594`, `PY:1093`) | | | |

Without valid interaction rows, S1 = 0, S3 = 0, the index is 0 and its confidence is `limitada` (`TS:600-602`, `PY:1098-1105`).

## 4. Indices, summary, confidence and flags

### 4.1 Formulas

| Index | Formula | TS | PY |
| --- | --- | --- | --- |
| Traceability (T) | `(T1 + T2 + T3 + T4 + T5) / 5` | 196 | 541 |
| Engagement (E) | `0.20 presence + 0.25 intensity + 0.20 alignment + 0.20 process + 0.15 validation` | 328-336 | 604-674 |
| Authorship (A) | `0.35 A1 + 0.20 A2 + 0.15 A3 + 0.10 A4 + 0.10 A5 + 0.10 A6` | 508 | 120, 941-948 |
| Agent support (S) | `0.55 S3 + 0.45 S1` | 588 | 121, 1144 |
| Executive summary | `0.20 T + 0.30 E + 0.40 A + 0.10 S` | 632-634 | 122, 1178-1185 |

TS rounds to one decimal. PY rounds index and summary scores to integers with Python's `round` (halves go to the even integer), clamps them to [0, 100], and reports engagement subdimensions as integers.

Effective weight of each scored atom in the executive summary:

| Index (summary weight) | Atom weights in the summary |
| --- | --- |
| Traceability (20 %) | T1-T5: 4 % each |
| Engagement (30 %) | C2, C3, C4: 2 % each; C6-C11: 1.25 % each; C12-C14: 2 % each; C16-C22: about 0.86 % each; C26, C27: 2.25 % each |
| Authorship (40 %) | A1: 14 %; A2: 8 %; A3: 6 %; A4, A5, A6: 4 % each |
| Agent support (10 %) | S3: 5.5 %; S1: 4.5 % |

### 4.2 Summary levels

| Summary score | Level |
| --- | --- |
| 85 or more | `muy alta` (very high) |
| 65 to under 85 | `alta` (high) |
| 40 to under 65 | `media` (medium) |
| 15 to under 40 | `baja` (low) |
| under 15 | `insuficiente` (insufficient) |

Same cut-offs in both implementations (`TS:647-653`, `PY:455-464`). The levels are score bands. They are not judgements of agency.

### 4.3 Confidence rules

| Index | TS | PY |
| --- | --- | --- |
| Traceability | `limitada` if there is no task start or no export; else `alta` if T4 = 100, T3 = 100 and T9 = 0; else `media` (`TS:204-212`) | `alta` if T4 = 100 and there is an export (task starts not required, T9 ignored); else `limitada` if there is no task start or no export; else `media` (`PY:542-547`) |
| Engagement | share of the 5 subdimensions in which more than half of the scored atoms are labelled `direct` in a fixed reliability table: 0.8 or more `alta`, 0.4 or more `media`, else `limitada` (`TS:387-409`) | same rule with a slightly different table (`PY:748-778`) |
| Authorship | `alta` with at least 30 timestamped src changes in at least 2 files; `media` with at least 10; else `limitada` (`TS:99-101, 530-538`) | same thresholds, counting all src changes (`PY:957-964`) |
| Agent support | no valid rows: `limitada`; 1-9 rows: `media`; 10 or more: `alta` (`TS:103, 598-608`) | under 10 rows: `limitada`; 10-24: `media`; 25 or more: `alta` (`PY:1145-1153`) |

With the current reliability tables, **Engagement confidence is always `media`** in both implementations (2 or 3 of 5 subdimensions qualify), whatever the amount of data.

### 4.4 Interpretation flag

Both implementations set `interpretationFlag` when Authorship is below 40 (`TS:616-623`, `PY:1163-1176`):

- with at least one valid interaction row and Agent support of 50 or more: "low Authorship together with high Agent support: the large insertions coincide with recent interaction with an agent; review that conversation";
- otherwise: "low Authorship together with low or no Agent support: there is content inserted in large blocks and no recorded conversation with an agent; these data cannot show where it came from".

Release v0.1.0 replaced earlier wording ("suspicion of literal copying", "possible paste") that overstated what the data can show. Section 5 explains why ordinary pastes are often invisible to Authorship and why low values can come from other causes. Read this flag as an invitation to inspect events, not as a finding.

### 4.5 Flags

Flags are Spanish strings in the output. English glosses:

| Index | Condition | Flag |
| --- | --- | --- |
| Traceability | T6, T7, T8 or T9 above 0 | N changes after the last export; N automatic restorations; N edits to protected files right after opening them; N large temporal discontinuities |
| Engagement | C15 > 0 | N actions outside `src/` or on files not expected by the manifest |
| Engagement | C28 > 0 | TS: one flag per massive change (at most 3), with size, file and time. PY: one flag with the count and the largest change |
| Engagement | C33 > 0; C35 > 0; T9 > 0 | files named like copy, backup, final or vN created; changes after task closure ("may be legitimate revision"); temporal discontinuities ("coverage note, no penalty") |
| Authorship | largest event size > 2 | "single event of N lines in FILE at TIME (metric A2)". In TS, N is a `cc` value although the text says "lines" |
| Authorship | regular cadence | "very uniform rhythm of changes in FILE between T1 and T2 (review the context)". TS: first window of 4 consecutive gaps between small changes of one file (5 events), all above 0, with CV < 0.15 (`TS:80-81, 457-466`). PY: every maximal run of gaps of at most 2000 ms that has at least 4 gaps and CV < 0.15 (`PY:102-103, 984-1015`) |
| Authorship | fewer than 10 src changes | "insufficient sample of editing events": TS puts it in `note`, PY in `flags` |
| Agent support | none | only notes: no conversation recorded, or only N interactions recorded |
| Summary | T < 40 | "insufficient traceability: read the other indices with caution" (both; `TS:636-638`, `PY:1187-1188`) |
| Summary | TS only | repeats the interpretation flag; "low validation (V): little evidence of test activity" when the validation subdimension is below 40 (`TS:639-643`) |

### 4.6 Output

Both implementations return `studentId`, `metricsSchemaVersion`, `atoms` (id to value), the four index objects (`score`, `confidence`, `flags`, optional `note`), `engagement.subdimensions`, `interpretationFlag` (string or `null`) and `summary` (`score`, `level`, `flags`) (`AgencyMetricsV2.ts:26-72`, `PY:149-161`). TS also returns, for every index, an `evidence` list with each atom's `name`, `value`, `unit`, `detail`, `interpretation`, `reliability` and `scored` flag; the Teacher UI shows it. PY adds `submissionId` and `contributionId`, returns no `evidence` lists, omits C23-C25 (54 atoms instead of 57), may return S2 as `null`, and leaves many atom values unrounded.

## 5. Known measurement limitations

1. **`changeCount` counts change objects, not text.** `file_changed.data.changeCount` is `event.contentChanges.length` (`TrackingService.ts:24`): the number of separate edits that VS Code reports in one callback. It is not a number of characters or lines. VS Code typically reports each typed character in its own callback, so most callbacks have `cc = 1`. Multi-cursor edits, formatters and refactorings produce callbacks with larger `cc`.
2. **Line ranges are replaced ranges, not inserted text.** `data.lines` stores the 1-based range that each edit replaced in the document before the change (`TrackingService.ts:19-22`). An insertion at a cursor covers one line, whatever its length. A paste of any size at a single cursor is therefore recorded like one keystroke (`cc = 1`, one line). Deleting or replacing a selection that spans many lines produces a large range.
3. **Consequences for A1-A4 and related atoms.**
   - A1, the "typed fraction", does not distinguish typed from pasted text. A paste at a cursor counts as a small event. A1 falls mainly with multi-edit callbacks (TS) or with large replaced ranges such as deletions and replacements (PY).
   - A2, the "largest paste event", measures the largest number of edits (TS) or replaced lines (PY) in one callback, not the size of pasted text. In a synthetic log in which one callback stood for a 100-line paste at the cursor, both implementations gave A1 = 100 and A2 = 100 and raised neither the largest-event flag nor the regular-cadence flag. C28 does not detect such pastes either.
   - A3 and the regular-cadence flag rely on timestamps assigned when each event is written, after the previous event has been encrypted and appended (Section 2.2). Sub-second gaps therefore include write latency and queueing. Key auto-repeat (below 40 ms) and thinking pauses (above 2 s) both count as implausible.
   - A4 correlates the event index with a cumulative sum of positive sizes, which always increases. The correlation is high for almost any sequence, and exactly 1 when all events have the same size, as with keystrokes of `cc = 1`. Pastes that do not change `cc` do not affect it.
   - A5 grows with character-by-character typing, which touches the same line many times. It reflects typing granularity as much as revision.
   - C6 and C17 use bands inherited from the first engine. At about one callback per typed character, sustained typing exceeds the C6 band (above about 10.7 callbacks per observable minute C6 is 0) and the C17 band (C17 is 0 above about 21 effective changes per save), while sparse large edits stay inside the bands. Several caps saturate after a few dozen keystrokes (C8 at 30 edits, C10 at 20 distinct lines, C14 at 4 zones).
4. **The tracker does not know who or what made an edit.** A callback can come from typing, pasting, a formatter, a code action or an AI tool that edits through the editor. In general VS Code does not report files written by external processes as `file_changed` unless they are open in the editor, and it reports `file_created`/`file_deleted` only for operations made through VS Code. Students can switch off `learningActivity.trackTextChanges`; then every change-based atom takes its missing-data value.
5. **Line numbers are positions at the time of each edit.** Inserting text above a line shifts its number. C10, C11, C14 and A5 count positions, not stable lines of code.
6. **Agent support depends on self-reported logs.** `agent-interactions.jsonl` is written by the AI agent itself when it follows the generated `AGENTS.md` (`AgentInstructionsService.ts:27-53`). It can be missing, incomplete or wrong, and its timestamps are written by the agent. A missing log does not show that no agent was used. A missing or empty log gives an Agent support score of **0, not "not available"**. That 0 enters the executive summary, so a submission without an agent log, including one from a student who used no agent, cannot exceed 90. A larger share of edits made within 10 minutes of an agent message raises Agent support and the summary. S1 counts characters, so long agent answers lower it whatever their content. The documented log format has no `taskId`. TS then treats every agent message as matching every task, while PY never matches: in the Repository S3 is 0 and S2 is `null`, Agent support cannot exceed 45, and the "high Agent support" branch of the interpretation flag cannot trigger.
7. **Confidence means data coverage, not validity.** Traceability is `alta` with one task start, one export and an unbroken hash chain (TS: and no pause of 15 min or more). Authorship is `alta` after 30 change events in 2 files, which can be about 30 keystrokes. Engagement confidence is always `media` (Section 4.3). In a synthetic log of about 7 seconds (one task, 12 single-character edits, one save, one export), both implementations returned Traceability 100 with confidence `alta`, Authorship about 92, and an executive summary of 72.1 (TS) and 70 (PY), level `alta`.
8. **Missing data is scored, not marked "not available".** Depending on the atom, missing inputs give 0, 50, 55 or 100 (Section 3). For an empty event log with no agent log (and a manifest that declares one task file), TS returns a summary of 27 and PY 21, both level `baja`, not `insuficiente`. T4, A2 and C22 are 100 in both; C18 and C19 are 100 in TS, and C13 and C20 are 100 in PY. Because PY sets A1 to 0 when there are no edits, PY also raises the low-Authorship interpretation flag ("content inserted in large blocks and no recorded conversation with an agent") for an empty log. These figures come from synthetic logs built for this document and run through both engines. They illustrate behaviour; they are not validation results.
9. **Thresholds are fixed and some atoms are structurally constant.** No threshold is normalised against a cohort. The code mentions a cohort-percentile mode for at least 8 submissions, but it is not implemented (`PY:69-73`). With Student 0.0.12, C35 is normally 0: finishing a task clears the active task, and a finished task cannot be started again (`LearningActivityService.ts:292-294, 343-350`), so later edits carry no `taskId`. In PY, C21 is 100 whenever a task was started. C26 counts only test files under `src/`, and C27 depends on the words the teacher used in task ids. The validation subdimension (15 % of Engagement) is therefore 0 for activities without test files under `src/` and without test-like task ids, and TS then adds the "low validation" flag.
10. **The hash chain is a review aid, not a forensic guarantee.** T4 only checks that each `previousHash` equals the preceding `hash`; the separate integrity check recomputes hashes. T4 is 100 for an empty log, barely moves (one break in 1,000 events gives 99.9), and does not detect a truncated or regenerated log. Timestamps come from the student's machine.

## 6. Teacher (TS) and Repository (PY) differences

The two implementations are **not yet equivalent**. The same submission can receive different atoms, index scores, confidence labels and flags in the Teacher extension and in the Repository. No automated test compares them: the tests check output shape and value ranges only (`VSC4EducationTeacher/test/integrityAndInteractions.test.ts:237-329`, `VSC4EducationRepository/backend/core/tests.py:496-551`). Rows marked * were confirmed by running both engines on synthetic logs.

| Area | Teacher (TS) | Repository (PY) |
| --- | --- | --- |
| Agent rows read | drops agent rows whose `agent` is not exactly `chatGPT`, `claude` or `copilot` (`SubmissionReviewService.ts:72-81`). If every agent row is dropped, S1 becomes 100 | keeps any row with a valid timestamp, actor and message (`PY:199-215`) |
| Undecryptable event lines | not caught per line while reading contributions (`SubmissionReviewService.ts:42-46`) | skipped, and the decryption warnings are discarded (`PY:133`, `evidence_crypto.py:96-105`); each skipped line appears as a T4 discontinuity |
| Path normalisation * | removes one leading `./` (`TS:736-738`) | removes every leading `.` and `/` (`PY:258-259`), so `.vsc4education/...` never matches the protected-path rule and T8 undercounts |
| Task starts and finishes | only events with a `taskId` | all timestamped events |
| Action events for C4 and C21 | on any path | without a path or on a work file |
| T2 * | capped at 100 | not capped; two finish events for one start give 200 |
| Traceability confidence * | requires a task start; T9 > 0 lowers `alta` to `media` | `alta` without task starts; ignores T9 |
| C9 full score | 30 lines (`TS:90`) | 40 (`PY:79`) |
| C11 full score | 40 (`TS:92`) | 50 (`PY:81`) |
| C12 without expected files | 50 (`TS:295`) | 55 (`PY:624`) |
| C13 * | concentration scored as is (`TS:296`) | `100 - concentration` (`PY:625-628`); without changes 100 instead of 0 |
| C18 * | `decay(t, 60)`; missing: 100 (`TS:97, 303, 931`) | `decay(t, 30)`; missing: 50 (`PY:86, 640-641`) |
| C19 | `decay(t, 60)`; missing: 100 (`TS:304`) | `decay(t, 45)`; missing: 50 (`PY:87, 642-643`) |
| C20 * | fewer than 2 tasks: 50; zero-length tasks included (`TS:934-938`) | zero-length tasks dropped; 1 task or fewer: 100 (`PY:828-837`) |
| C21 * | share of actions that carry a `taskId` (`TS:306`) | share of started tasks with an action, practically always 100 (`PY:645-648`) |
| C23-C25 * | computed (context) | not computed |
| C29 * | per file; gap over 30 s; small block = every event `cc ≤ 2` (`TS:983-1008`) | across files; gap of 30 s or more; small block = summed `nl ≤ 3` (`PY:91-92, 847-866`) |
| C31 * | number of pauses (`TS:322`) | median pause in minutes (`PY:681`) |
| Engagement reliability table | C2, C3, C4 `estimated`; C20 `estimated` only when a task has no finish (`TS:387-398`) | C4 `direct`; C20 always `estimated` (`PY:753-767`). Both always yield `media` |
| Engagement flags | one flag per massive change, at most 3 | one summary flag for C28 |
| A1 * | unit `cc`; no sized changes: 50 (`TS:433-438`) | unit `nl` (else `cc`); no units: 0 (`PY:893-898`), which can trigger the interpretation flag on an empty log |
| A2 | size `cc` | size `nl` (else `cc`) |
| A3 | small changes require `cc > 0` | changes with `cc = 0` count as small (`PY:976`) |
| A4 | sized changes; size `cc`; a correlation that cannot be computed counts as 0 | all timestamped src changes; size `nl` (else `cc`); such files are skipped (`PY:1017-1049`) |
| A6 | mean blocks per file (`TS:496`) | maximum blocks over files (`PY:918`) |
| A7 | 10 min, work files only (`TS:83, 498`) | 5 min, any file (`PY:101, 921`) |
| A10 | work files only | any file |
| Regular-cadence flag | sliding window of 4 gaps of any length, first hit per file | runs of gaps of at most 2000 ms, CV over the whole run, every run can be flagged |
| Low-sample message | `note` | flag |
| S2 * | tasks match when an id is missing; no pairs: 0 (`TS:569-576`) | ids must be present and equal; no pairs: `null` (`PY:1130-1140`) |
| S3 * | message at or before the change, within 10 min inclusive; ids match when one is missing (`TS:578-586`) | message strictly before the change, within 10 min; ids must be present and equal (`PY:1119-1128`) |
| S1 | groups with no characters count as 0; characters counted as UTF-16 code units | such groups are skipped; characters counted as code points |
| Agent support confidence * | 1-9 rows `media`, 10 or more `alta` | under 10 `limitada`, 10-24 `media`, 25 or more `alta` |
| Summary flags * | traceability, interpretation and low-validation flags | traceability flag only |
| Rounding and output | one decimal; `evidence` lists; 57 atoms | integers (halves to even); no `evidence`; 54 atoms; `submissionId`, `contributionId` |

## 7. Deprecated first engine (`observableAgency`)

The first engine is computed by `VSC4EducationTeacher/src/services/AgencyMetricsService.ts` and by `VSC4EducationRepository/backend/core/services/submission_review.py` (`GET /api/submissions/{id}/review/`). It produces one 0-100 `observableAgency` score: the weighted mean of six dimension scores (Continuity 20, Effective editing 25, Relevance 20, Process management 15, Iteration and refinement 10, Validation and submission 10), minus contextual penalties of up to 62 points, with the same level cut-offs as Metrics 2 (`AgencyMetricsService.ts:211-294`, `submission_review.py:384-471`). The metrics inside each dimension differ between the two implementations.

This engine is **deprecated**. It is superseded by Metrics 2, is not documented further, and every caveat in this document applies to it. In v0.1.0 it is still displayed: in the Repository in the submission header ("Observable agency", "Confidence"), the submission "Main" and "Metrics" tabs, and the activity "Submission analysis" and "Dashboard" tabs; in the Teacher in the overview sections of the review panels. The optional `agency` section of private rubrics refers to `observableAgency.score` ([assessment-rubrics.md](assessment-rubrics.md)).

## 8. Interpretation guidance

- **Use Metrics 2 only to locate events for human inspection.** A flag, a low atom or a timestamp tells you where to look: open the events around that time, the Git history and the code, and judge from them.
- **Never use the scores, levels or flags for grading or for misconduct decisions,** and do not use them as the main evidence in any decision about a student. If a rubric has an `agency` section, set `mode: none`.
- **Check data coverage first.** Was text tracking on? Are there task events and an export? Was the private key available? Is there an agent log? Missing inputs produce numbers, not gaps (Section 5, items 6 and 8).
- **Read the four indices separately.** The executive summary averages away compensating values and includes a 10 % term that is 0 whenever there is no agent log.
- **Treat a missing agent log as missing data,** not as proof that no agent was used. Treat high Agent support as a pattern in self-reported timestamps, not as proof of copying.
- **Do not compare across implementations or activities.** Teacher and Repository numbers for the same submission can differ (Section 6). Activities differ in files under `src/`, test files and task ids, and these change several atoms.
- **Talk to the student** when the evidence is unclear. The recorded process is incomplete by design (see [security-limitations.md](security-limitations.md), [evidence-and-privacy.md](evidence-and-privacy.md) and [events.md](events.md)).
