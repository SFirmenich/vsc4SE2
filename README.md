# VSCode4Education

[![CI](https://github.com/SFirmenich/vsc4SE2/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/SFirmenich/vsc4SE2/actions/workflows/ci.yml)

VSCode4Education supports programming learning activities carried out in Visual Studio Code. Teachers author an activity and export it as a ZIP package. Students import the package, work on the project while the extension records local process evidence (task state, events such as file changes and terminal commands, Git checkpoints, and agent conversation logs when agents write them), and export a submission ZIP. Teachers then import the submission to review both the code and the recorded process.

The components share a file-based contract: the portable activity and submission structure documented in [`docs/`](docs/README.md). No component's user interface or database is the source of truth.

## Components and names

| Component | Source folder | Name shown in VS Code | Version | Requirement |
| --- | --- | --- | --- | --- |
| VSCode4Education Teacher | [`VSC4EducationTeacher/`](VSC4EducationTeacher) | Learning Activity Tracker - Teacher | 0.1.1 | VS Code 1.95 or later |
| VSCode4Education Student | [`VSC4EducationStudents/`](VSC4EducationStudents) | VSC4SE2 - Student | 0.0.12 | VS Code 1.114 or later |
| VSCode4Education Repository (optional) | [`VSC4EducationRepository/`](VSC4EducationRepository) | not an extension (web application) | frontend 0.1.0 | Python 3.10 or later, Node.js |

The project is called VSCode4Education. The repository slug `vsc4SE2` is historical, and the Student extension keeps that prefix in its display name and package name (`vsc4se2-student`). The display names in the table come from each extension's `package.nls.json`. They are the names users see in the VS Code Extensions view. With VS Code set to Spanish, names and command titles are localized, for example "Learning Activity Tracker - Docente", "VSC4SE2 - Estudiante", and `VSC4Education: modo de creacion`. Some documents in `docs/` use the earlier name "Learning Activity Tracker - Student" for the Student extension.

```text
Teacher     author -> validate -> export student ZIP (and a private teacher ZIP)
Student     import activity ZIP -> register -> start/finish tasks -> export submission ZIP
Teacher     import teacher ZIP and submission ZIPs -> review -> export feedback
Repository  (optional) imports the same activity and submission ZIPs for course-level organization and metrics
```

## Requirements

- Visual Studio Code 1.95 or later for the Teacher extension, and 1.114 or later for the Student extension (`engines.vscode` in each `package.json`). Installing both extensions on one machine therefore requires 1.114 or later.
- Git is optional. When Git is available and enabled (setting `learningActivity.enableGitIntegration`), the Student extension uses it for checkpoints; otherwise the activity continues without Git. The Teacher extension reads the Git history in submissions with read-only `git log`, `git show`, and `git diff`.
- Operating systems: development and the walkthrough in the article used macOS. Other platforms supported by VS Code have not been systematically tested.
- Building from source requires Node.js and npm. The Repository backend requires Python 3.10 or later, because it depends on Django 5.x (see [`requirements.txt`](VSC4EducationRepository/backend/requirements.txt)).

## Installing the packaged extensions

The packaged extensions are published as assets of the GitHub release [v0.1.0](https://github.com/SFirmenich/vsc4SE2/releases/tag/v0.1.0):

- for teachers: `learning-activity-tracker-teacher-0.1.1.vsix`
- for students: `vsc4se2-student-0.0.12.vsix`

Install a downloaded file in one of these ways:

- In VS Code, open the Command Palette, run **Extensions: Install from VSIX...**, and select the file.
- From a terminal, run `code --install-extension <file>.vsix`. On macOS, add the `code` command first with **Shell Command: Install 'code' command in PATH**.

After installation, the extensions appear as "Learning Activity Tracker - Teacher" (`SDFZ.learning-activity-tracker-teacher`) and "VSC4SE2 - Student" (`SDFZ.vsc4se2-student`). Teachers who want to try the student side can install both.

## Quick start

### Teacher: create and export an activity

1. Run **VSC4Education: creation mode** from the Command Palette.
2. Choose **Start new learning activity** and select a folder. The extension scaffolds the activity there and adds the folder to the workspace. The scaffold includes `manifest.json`, `tasks/`, `theory/`, `starter/`, `agent/instructions.md`, and the private `assessment/rubrics/` and `assessment/solutions/` folders. Run the command again to open the panel on the new activity.
3. Edit these files in the normal VS Code editors. The panel refreshes when files are saved, and the **Validation** tab lists errors and warnings.
4. When validation passes, click **Generate signatures** to create the evidence key pair. Then click **Export student ZIP** for the package you distribute, and **Export teacher ZIP** for the package you keep private, which holds the rubrics, solutions, and private evidence key.

### Student: work on an activity

1. Run **Learning Activity: Load Activity from ZIP** (or **Learning Activity: Load Activity from URL**). Select the activity ZIP and a destination folder, preferably an empty one.
2. When prompted, register with your institutional identifier, first name, and last name (**Learning Activity: Register Student**).
3. In the Student Panel (**Learning Activity: Open Student Panel**), start each task before working on it and finish it when done (**Learning Activity: Start Task** / **Finish Task**).
4. At the end of a work session, run **Learning Activity: Close Session** before closing VS Code. It saves open files and records the end of the session.
5. Run **Learning Activity: Export Submission** and hand in the ZIP as your teacher instructs. The ZIP contains the project, the `.vsc4education/` evidence folder, and the local Git history when present.

### Teacher: review submissions

1. Run **VSC4Education: revision mode** and create or open a review workspace.
2. Click **Import teacher activity ZIP**, then click **Import submission ZIP** for each submission.
3. Inspect each submission in the tabs Overview, Metrics 2, Tasks, Files, Evidence, Git, Agent, Assessment, and Integrity. Record feedback in **Assessment** (**Save feedback**) and click **Export feedback** to produce a feedback ZIP.

Imported submissions are treated as untrusted. Neither the Teacher extension nor the Repository executes student code or installs dependencies.

Some older documents use earlier command names, for example `Learning Activity Teacher: Open Teacher Panel`. In release 0.1.0, the Teacher extension's entry points are the two `VSC4Education:` commands above. For full walkthroughs, see the [professor manual](docs/professor-manual.md) (in Spanish), the [Teacher extension overview](docs/teacher-extension.md), and the [Student extension overview](docs/student-extension.md).

## Running and packaging the extensions from source

```bash
cd VSC4EducationTeacher        # or VSC4EducationStudents
npm install
```

Open that folder in VS Code and press F5, using the launch configuration "Run Learning Activity Tracker - Teacher" or "Run Extension". Alternatively, open the repository root and choose "Run extension: Professors", "Run extension: Students", or "Run both extensions: Same window". Each launch configuration builds the extension first.

To produce the VSIX files:

```bash
cd VSC4EducationTeacher
npm run compile
npm run package                # runs "vsce package"

cd ../VSC4EducationStudents
npx @vscode/vsce package       # its vscode:prepublish script builds the production bundle
```

In the Student project, `npm run package` builds only the esbuild bundle; `@vscode/vsce` creates the VSIX.

## Repository application (optional)

`VSC4EducationRepository` organizes activities and submissions by course and group. It stores the original ZIPs as the durable artifacts and derives metrics, comparisons, and review views from them. Optionally, it can act as an event server that returns signed receipts for selected student event hashes. It does not execute student code. The backend uses Django and Django REST Framework, with SQLite by default. The frontend uses React and Vite.

### Local development

```bash
cd VSC4EducationRepository/backend
python3 -m venv .venv
source .venv/bin/activate          # Windows PowerShell: .\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
python manage.py migrate
python manage.py runserver         # API at http://127.0.0.1:8000/api

cd VSC4EducationRepository/frontend    # in a second terminal
npm install
npm run dev                        # UI at http://localhost:5173
```

To point the UI at another backend, set `VITE_API_BASE`. After running `npm install` in `frontend/`, you can start both services with `VSC4EducationRepository/start-dev.sh` (macOS/Linux) or with `start-dev.ps1` / `start-dev.cmd` (Windows). For usage, see [docs/repository.md](docs/repository.md) and sections 9-14 of the professor manual.

### Production deployment

The checked-in configuration is a local development configuration. Do not expose it on a network as is. The relevant code is in `VSC4EducationRepository/backend/repository/settings.py` and `backend/core/services/event_receipts.py`:

- `DEBUG = True`, a hard-coded `SECRET_KEY`, and `ALLOWED_HOSTS` limited to `127.0.0.1` and `localhost`.
- Django REST Framework uses `AllowAny`, so every API endpoint is unauthenticated, including ZIP imports, submission reviews, and ingestion-token issuance. Only the student event-session endpoints check an ingestion or session token.
- With `DEBUG` enabled, Django serves `MEDIA_ROOT` under `/media/`. By default, that folder holds the uploaded ZIPs and the Repository's Ed25519 event-signing private key (`repository-private/event-signing-key.json`).
- Ingestion tokens are issued without an expiry date, and no endpoint revokes them. The `expires_at` and `revoked_at` fields are honored only when set. No rate limiting is configured.

A production deployment would require at least the following:

- HTTPS through a TLS-terminating reverse proxy, `DEBUG = False`, explicit `ALLOWED_HOSTS`, and a production application server instead of `manage.py runserver`.
- Authentication for teachers, and per-course authorization on all teacher-facing endpoints.
- Secret management: read `SECRET_KEY` from the environment, and keep the signing key, with restricted file permissions, outside any served directory. The key's location can be changed with the `VSC4EDU_EVENT_SIGNING_PRIVATE_KEY` Django setting.
- Ingestion-token handling: only authorized teachers issue tokens, tokens have a short validity, they are revoked and rotated per course or term, and student endpoints are rate-limited. The token travels inside the student activity ZIP (`manifest.repository.eventServer`), so anyone holding the ZIP can use it while the token is valid.
- Storage permissions: only the service account can read the database (`VSC4EDU_REPOSITORY_DB`) and the media folder (`VSC4EDU_REPOSITORY_MEDIA_ROOT`), and uploaded files are never served without authentication.
- Backups of the database and of the original ZIPs.
- A retention and deletion policy for submissions and personal data (see [docs/evidence-and-privacy.md](docs/evidence-and-privacy.md)).

No Docker or other deployment files are provided.

## Tests

| Component | Command (in the component folder) | Tests | Scope |
| --- | --- | --- | --- |
| Teacher | `npm test` | 25 (mocha, Node.js) | activity validation (IDs, dependency cycles, unsafe paths, rubrics); ZIP export and submission import with path-traversal checks; event hash-chain integrity; agent-log parsing; agency and Metrics 2 calculations; read-only Git review; feedback storage; import of terminal command events |
| Student | `npm test` | 30 (`src/test/*.test.ts`) | hash chain; per-student state and event isolation; identity binding; event-server anchoring policy; generation and restoration of `AGENTS.md`, `AGENTS.override.md` and `CLAUDE.md`; activity loading; Git integration (missing Git, initialization, preserved history, attribution); terminal command capture (path shortening, secret masking, output tail, and one real command through shell integration, skipped when the local shell has none); text changes have no setting, and changes to the terminal tracking settings and their values at session start are logged |
| Repository backend | `python manage.py test` | 26 (Django) | activity and submission ZIP import; missing optional evidence; partially invalid JSONL; rejection of corrupt required JSON and path traversal; checksum deduplication; signed event receipts; review, metrics, and dashboard endpoints; hash-mismatch detection; terminal command events |

The Student suite uses `@vscode/test-cli`. Its `pretest` step builds an example ZIP, compiles, and lints. The tests then run inside a separate VS Code instance, which is downloaded on first use. The Repository frontend has no automated tests; `npm run build` type-checks it.

Continuous integration ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) runs on every push and pull request. It runs the Teacher tests, the Repository backend tests, and the Student type-check, lint, and compile steps. The Student test suite needs a VS Code instance, so it is not part of CI and is run locally.

## Documentation

Start at [docs/README.md](docs/README.md). The main documents are:

- [project-and-extensions-spec.md](docs/project-and-extensions-spec.md): overall specification of the three components and their shared contract.
- [activity-format.md](docs/activity-format.md): activity ZIP layout and `manifest.json` fields.
- [events.md](docs/events.md): event model (encrypted JSON Lines and the per-student hash chain).
- [teacher-student-compatibility.md](docs/teacher-student-compatibility.md): compatibility rules between Teacher exports and the Student extension.
- [security-limitations.md](docs/security-limitations.md): security, privacy, and limitations of the recorded evidence.
- [evidence-and-privacy.md](docs/evidence-and-privacy.md): threat model, data inventory, retention, and student access.
- [metrics-v2.md](docs/metrics-v2.md): definition and limitations of the exploratory Metrics 2 indicators.
- [adherence-pilot/](docs/adherence-pilot/README.md): scripted pilot of agent-instruction adherence with Claude Code and Codex (study, scripts, activity, transcripts and results).
- [professor-manual.md](docs/professor-manual.md): complete manual for the teacher-facing components (in Spanish).
- [teacher-extension.md](docs/teacher-extension.md) and [student-extension.md](docs/student-extension.md): overviews of the two extensions.
- [activity-authoring-guide.md](docs/activity-authoring-guide.md) and [teacher-activity-authoring.md](docs/teacher-activity-authoring.md): preparing and packaging an activity.
- [submission-review.md](docs/submission-review.md): reviewing submissions in the Teacher extension and in the Repository.
- [rubrics.md](docs/rubrics.md) and [assessment-rubrics.md](docs/assessment-rubrics.md): private per-task rubrics and their YAML format, with a [JSON Schema](docs/schemas/assessment-rubric.schema.json).
- [teacher-security-limitations.md](docs/teacher-security-limitations.md): security boundaries of the Teacher extension.
- [repository.md](docs/repository.md): Repository architecture, data model, import behavior, and API.
- [design/](docs/design/README.md): C4 architecture model (Structurizr DSL).
- [examples/](docs/examples): example activity and submission ZIPs.

## Limitations

- Evidence is recorded locally on a machine the student controls, including its files, Git history, clock, and VS Code installation.
- The per-student hash chain detects inconsistent edits. It does not detect truncation or a regenerated log unless online Repository receipts are compared.
- `AGENTS.md` instructions are advisory. Agents may not follow them, and the extension restores `AGENTS.md`, `AGENTS.override.md` and `CLAUDE.md` only while it is active. Other instruction sources, such as `CLAUDE.local.md`, files under `.claude/` or each assistant's user-level settings, are not controlled. A scripted pilot with Claude Code and Codex is reported in [docs/adherence-pilot](docs/adherence-pilot/README.md).
- Agent conversation records are self-reported by agents. The extension cannot read the private chats of external tools, and a missing record does not show that no AI assistance was used.
- Terminal commands are recorded only in VS Code terminals with shell integration (not, for example, in `cmd.exe` or outside VS Code). Command lines and the output of failed commands may contain personal data; secret masking is best-effort.
- The Metrics 2 indicators are exploratory and have not been validated.
- VSCode4Education is not a proctoring or forensic tool. Integrity checks, receipts, and metrics are review aids, not proof of authorship or misconduct.
- High-stakes use requires external verification and institutional procedures (see [docs/security-limitations.md](docs/security-limitations.md)).

## License, support, and citation

- License: MIT. See [LICENSE.txt](LICENSE.txt).
- Support: open an issue at <https://github.com/SFirmenich/vsc4SE2/issues> or write to sdfirmenich@uloyola.es.
- Citation: a software article describing VSCode4Education is under review at SoftwareX. Until it is published, please cite this repository and the release you used.
