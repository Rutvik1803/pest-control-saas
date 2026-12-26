# API endpoints

> Generated from the code. Do not edit by hand.
> Update with `cd backend && python -m app.export_openapi`. A test fails if this file is out of date.

Version 0.1.0. Full spec: [openapi.json](openapi.json). Try it live at http://127.0.0.1:8000/docs while the server runs in development.

| Method | Path | What it does | Login needed | Area | Responses |
|---|---|---|---|---|---|
| GET | `/audit` | Who did what | yes | audit log | 200, 401, 403, 422 |
| POST | `/auth/change-password` | Change my password | yes | auth | 200, 400, 401, 422 |
| POST | `/auth/login` | Log in | no | auth | 200, 401, 403, 422 |
| POST | `/auth/logout` | Log out | no | auth | 200, 403 |
| GET | `/auth/me` | Who am I? | yes | auth | 200, 401 |
| GET | `/business` | Show my business details | yes | business | 200, 401, 403 |
| PATCH | `/business` | Change my business details | yes | business | 200, 401, 403, 422 |
| GET | `/customers` | Search customers | yes | customers | 200, 401, 403, 422 |
| POST | `/customers` | Add a customer | yes | customers | 201, 401, 403, 422 |
| GET | `/customers/{customer_id}` | Get one customer | yes | customers | 200, 401, 403, 404, 422 |
| PATCH | `/customers/{customer_id}` | Edit a customer | yes | customers | 200, 401, 403, 404, 422 |
| POST | `/customers/{customer_id}/erase` | Erase a customer's personal data | yes | privacy | 200, 401, 403, 404, 409, 422 |
| GET | `/customers/{customer_id}/export` | Everything we hold about a customer | yes | privacy | 200, 401, 403, 404, 422 |
| GET | `/health` | Is the server alive? | no | system | 200 |
| GET | `/invoices` | List invoices | yes | invoices | 200, 401, 403, 422 |
| GET | `/invoices/{invoice_id}` | Get one invoice | yes | invoices | 200, 401, 403, 404, 422 |
| GET | `/invoices/{invoice_id}/bill` | The printable bill | yes | invoices | 200, 401, 403, 404, 422 |
| POST | `/invoices/{invoice_id}/pay` | Record a payment | yes | invoices | 200, 401, 403, 404, 409, 422 |
| POST | `/invoices/{invoice_id}/undo-payment` | Undo a payment recorded by mistake | yes | invoices | 200, 401, 403, 404, 409, 422 |
| GET | `/jobs` | List jobs | yes | jobs | 200, 401, 403, 422 |
| POST | `/jobs` | Create a job from a quote | yes | jobs | 201, 401, 403, 404, 422 |
| GET | `/jobs/{job_id}` | Get one job | yes | jobs | 200, 401, 403, 404, 422 |
| PATCH | `/jobs/{job_id}` | Schedule, reschedule, or reassign a job | yes | jobs | 200, 401, 403, 404, 409, 422 |
| POST | `/jobs/{job_id}/cancel` | Cancel a job | yes | jobs | 200, 401, 403, 404, 409, 422 |
| POST | `/jobs/{job_id}/complete` | Mark a job done (office) | yes | jobs | 200, 401, 403, 404, 409, 422 |
| POST | `/jobs/{job_id}/confirm` | The customer confirmed the visit | yes | jobs | 200, 401, 403, 404, 409, 422 |
| POST | `/jobs/{job_id}/invoice` | Make the bill for a completed job | yes | invoices | 201, 401, 403, 404, 409, 422 |
| GET | `/jobs/{job_id}/photos` | Photos on a job (office) | yes | job photos | 200, 401, 403, 404, 422 |
| POST | `/jobs/{job_id}/photos` | Add a photo to a job (office) | yes | job photos, job photos | 201, 401, 403, 404, 409, 413, 422 |
| GET | `/jobs/{job_id}/report` | The printable service report | yes | service report | 200, 401, 403, 404, 409, 422 |
| POST | `/jobs/{job_id}/unconfirm` | Undo a confirmation recorded by mistake | yes | jobs | 200, 401, 403, 404, 409, 422 |
| GET | `/my/jobs` | My jobs for a day | yes | my jobs (technician) | 200, 401, 403, 422 |
| GET | `/my/jobs/{job_id}` | One of my jobs | yes | my jobs (technician) | 200, 401, 403, 404, 422 |
| POST | `/my/jobs/{job_id}/complete` | I finished this job | yes | my jobs (technician) | 200, 401, 403, 404, 409, 422 |
| GET | `/my/jobs/{job_id}/photos` | Photos on my job | yes | job photos, my jobs (technician) | 200, 401, 403, 404, 422 |
| POST | `/my/jobs/{job_id}/photos` | Add a photo to my job | yes | job photos, my jobs (technician) | 201, 401, 403, 404, 409, 413, 422 |
| GET | `/overview` | Today at a glance | yes | overview | 200, 401, 403, 422 |
| GET | `/payouts/history` | Payout history | yes | technician payouts | 200, 401, 403, 404, 422 |
| GET | `/payouts/jobs` | The completed jobs behind a technician's balance | yes | technician payouts | 200, 401, 403, 404, 422 |
| PATCH | `/payouts/jobs/{job_id}` | Correct the pay on one completed job | yes | technician payouts | 200, 401, 403, 404, 409, 422 |
| POST | `/payouts/pay` | Pay a technician for these jobs | yes | technician payouts | 201, 401, 403, 404, 409, 422 |
| GET | `/payouts/summary` | What do I owe each technician? | yes | technician payouts | 200, 401, 403 |
| GET | `/payouts/{payout_id}` | One payout receipt | yes | technician payouts | 200, 401, 403, 404, 422 |
| GET | `/payouts/{payout_id}/receipt` | The printable payout receipt | yes | technician payouts | 200, 401, 403, 404, 422 |
| POST | `/payouts/{payout_id}/void` | Void a payout recorded by mistake | yes | technician payouts | 200, 401, 403, 404, 409, 422 |
| GET | `/photos/{photo_id}` | Download a photo | yes | job photos | 200, 401, 403, 404, 422 |
| DELETE | `/photos/{photo_id}` | Delete a photo | yes | job photos | 204, 401, 403, 404, 422 |
| GET | `/push/config` | Can this server send notifications, and the key a device needs | yes | push notifications | 200, 401 |
| POST | `/push/subscriptions` | Turn notifications on for this device | yes | push notifications | 201, 401, 409, 422 |
| POST | `/push/test` | Send a test notification to my own devices | yes | push notifications | 200, 401, 409 |
| POST | `/push/unsubscribe` | Turn notifications off for this device | yes | push notifications | 204, 401, 422 |
| POST | `/quotes/calculate` | Calculate the price | yes | quotes | 200, 401, 403, 404, 422 |
| GET | `/ready` | Is the server ready? (checks the database) | no | system | 200 |
| GET | `/reminders` | Today's reminders | yes | whatsapp reminders | 200, 401, 403, 422 |
| GET | `/reminders/settings` | Reminder wording and timing | yes | whatsapp reminders | 200, 401, 403 |
| PATCH | `/reminders/settings` | Change reminder wording and timing | yes | whatsapp reminders | 200, 401, 403, 422 |
| GET | `/reminders/{reminder_id}` | One reminder | yes | whatsapp reminders | 200, 401, 403, 404, 422 |
| POST | `/reminders/{reminder_id}/opt-out` | The customer said STOP | yes | whatsapp reminders | 200, 401, 403, 404, 422 |
| POST | `/reminders/{reminder_id}/reopen` | Put a reminder back to pending | yes | whatsapp reminders | 200, 401, 403, 404, 409, 422 |
| POST | `/reminders/{reminder_id}/sent` | I sent it | yes | whatsapp reminders | 200, 401, 403, 404, 409, 422 |
| POST | `/reminders/{reminder_id}/skip` | Skip this reminder | yes | whatsapp reminders | 200, 401, 403, 404, 409, 422 |
| GET | `/services` | Show the price list | yes | price list | 200, 401, 403, 422 |
| POST | `/services` | Add a service to the price list | yes | price list | 201, 401, 403, 409, 422 |
| PATCH | `/services/{service_id}` | Change a service or its price | yes | price list | 200, 401, 403, 404, 409, 422 |
| GET | `/technicians` | Technicians a job can be given to | yes | team | 200, 401, 403 |
| GET | `/users` | List my team | yes | team | 200, 401, 403 |
| POST | `/users` | Add a team member | yes | team | 201, 401, 403, 409, 422 |
| POST | `/users/{user_id}/deactivate` | Switch a team member's access off | yes | team | 200, 400, 401, 403, 404, 422 |
| PATCH | `/users/{user_id}/pay` | Set a technician's pay per job | yes | team | 200, 400, 401, 403, 404, 422 |
| POST | `/users/{user_id}/reactivate` | Switch a team member's access back on | yes | team | 200, 401, 403, 404, 422 |
| POST | `/users/{user_id}/reset-password` | Set a new password for a team member | yes | team | 200, 400, 401, 403, 404, 422 |
| GET | `/warranties` | Is this house under warranty? | yes | warranties | 200, 401, 403, 422 |
