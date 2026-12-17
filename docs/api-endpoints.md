# API endpoints

> Generated from the code. Do not edit by hand.
> Update with `cd backend && python -m app.export_openapi`. A test fails if this file is out of date.

Version 0.1.0. Full spec: [openapi.json](openapi.json). Try it live at http://127.0.0.1:8000/docs while the server runs in development.

| Method | Path | What it does | Login needed | Area | Responses |
|---|---|---|---|---|---|
| POST | `/auth/login` | Log in | no | auth | 200, 401, 403, 422 |
| POST | `/auth/logout` | Log out | no | auth | 200, 403 |
| GET | `/auth/me` | Who am I? | yes | auth | 200, 401 |
| GET | `/customers` | Search customers | yes | customers | 200, 401, 403, 422 |
| POST | `/customers` | Add a customer | yes | customers | 201, 401, 403, 422 |
| GET | `/customers/{customer_id}` | Get one customer | yes | customers | 200, 401, 403, 404, 422 |
| PATCH | `/customers/{customer_id}` | Edit a customer | yes | customers | 200, 401, 403, 404, 422 |
| GET | `/health` | Is the server alive? | no | system | 200 |
| POST | `/quotes/calculate` | Calculate the price | yes | quotes | 200, 401, 403, 404, 422 |
| GET | `/services` | Show the price list | yes | price list | 200, 401, 403, 422 |
| POST | `/services` | Add a service to the price list | yes | price list | 201, 401, 403, 409, 422 |
| PATCH | `/services/{service_id}` | Change a service or its price | yes | price list | 200, 401, 403, 404, 409, 422 |
| GET | `/users` | List my team | yes | team | 200, 401, 403 |
| POST | `/users` | Add a team member | yes | team | 201, 401, 403, 409, 422 |
| POST | `/users/{user_id}/deactivate` | Switch a team member's access off | yes | team | 200, 400, 401, 403, 404, 422 |
| PATCH | `/users/{user_id}/pay` | Set a technician's pay per job | yes | team | 200, 400, 401, 403, 404, 422 |
| POST | `/users/{user_id}/reactivate` | Switch a team member's access back on | yes | team | 200, 401, 403, 404, 422 |
