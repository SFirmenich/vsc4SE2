# VSCode4Education Repository

Local repository for VSCode4Education activities and student submissions.

The app stores the original ZIP files and extracts normalized metadata for
searching, metrics, and comparison. It does not execute student code or install
student dependencies.

## Structure

- `backend/`: Django + Django REST Framework API using SQLite by default.
- `frontend/`: React + Vite local UI.

## Backend

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
python manage.py migrate
python manage.py runserver
```

Useful API endpoints:

- `POST /api/activities/import-zip/`
- `POST /api/activity-versions/{id}/submissions/import-zip/`
- `POST /api/integration/teacher/activity-zip/`
- `POST /api/integration/teacher/submission-zip/`
- `GET /api/activity-versions/{id}/metrics/`
- `GET /api/activity-versions/{id}/comparison/`

All ZIP upload endpoints expect multipart form data with a `zip` file field.

## Frontend

```powershell
cd frontend
npm install
npm run dev
```

By default the UI expects the backend at `http://127.0.0.1:8000/api`.
Override it with `VITE_API_BASE` if needed.
