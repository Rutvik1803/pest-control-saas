# API endpoints

> Generated from the code. Do not edit by hand.
> Update with `cd backend && python -m app.export_openapi`. A test fails if this file is out of date.

Version 0.1.0. Full spec: [openapi.json](openapi.json). Try it live at http://127.0.0.1:8000/docs while the server runs in development.

| Method | Path | What it does | Login needed | Area | Responses |
|---|---|---|---|---|---|
| POST | `/auth/login` | Log in | no | auth | 200, 401, 403, 422 |
| POST | `/auth/logout` | Log out | no | auth | 200, 403 |
| GET | `/auth/me` | Who am I? | yes | auth | 200, 401 |
| GET | `/health` | Is the server alive? | no | system | 200 |
