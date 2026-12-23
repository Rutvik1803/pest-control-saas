# Problems we hit and how we fixed them

A journal of what went wrong, how we found it, how we backtracked, and what now stops it happening again. This is the best interview material in the project: "tell me about a hard bug" and "tell me about a time you changed your mind" are answered here with real examples.

Related: [tech-decisions.md](tech-decisions.md) (what we use and why) · [system-design.md](system-design.md) (how it fits together) · [security.md](security.md) (checklist)

Entries 1 to 27 are from 2026-12-17; entries 28 to 31 are from 2026-12-21.

## Index

| # | Problem | Kind | Severity |
|---|---|---|---|
| 1 | The business was not what we assumed (no recurring contracts) | Wrong assumption | Shaped the whole data model |
| 2 | Mac's Python 3.9 crashed on modern syntax | Environment | Low |
| 3 | Docker port already in use | Environment | Low |
| 4 | Alembic couldn't find the app code | Setup | Low |
| 5 | Migration failed on `%I` in the SQL | Tooling gotcha | Medium |
| 6 | App's database role could touch Alembic's table | Security (least privilege) | Low |
| 7 | First commit had the work email | Git identity | Low |
| 8 | Logout didn't really log out (JWT) | **Design reversal** | High |
| 9 | A command "succeeded" but changed nothing | Tooling gotcha | Low |
| 10 | Swagger's "Try it out" login would have been refused | Found before it bit | Medium |
| 11 | Reactivating someone could have revived old sessions | Security (found by mutation test) | Medium |
| 12 | A hidden NUL character caused a 500 error | **Security / robustness** | Medium |
| 13 | Bandit flagged SQL built with f-strings | Rule erosion | Low |
| 14 | The API said "saved" before it saved | **Correctness, invisible to unit tests** | **High** |
| 15 | Gaps found but not fixed yet | Known risks | Various |
| 16 | New tests failed in bulk because the test clean-up forgot a table | Test tooling | Low (but noisy) |
| 17 | A "no leak" test matched a number inside an id | Fragile test | Low |
| 18 | A deliberate-bug experiment silently never ran | Test method | Low, but it would have given false comfort |
| 19 | A test expected the wrong answer, and the code was better | Wrong expectation | Low |
| 20 | A refactoring script silently skipped one step | Tooling slip | Low |
| 21 | The real-server script crashed while counting its results | Test tooling | Low |
| 22 | A zero total came back as "0" instead of "0.00" | Real bug (inconsistent money format) | Low |
| 23 | Two checks I wrote were wrong, and one repeated an old mistake | Wrong expectations | Low |
| 24 | One test errored once during a slow run (explained: the laptop was asleep) | Environment, with a real hardening fix | Low |
| 25 | With the database frozen, a request hung forever | **Real weakness, found by an experiment** | Medium |
| 26 | Two things in my experiments and checks were wrong | Wrong experiments | Low |
| 27 | Three of my reminder tests expected the wrong thing | Wrong expectations | Low |
| 28 | An oversized chunked request got 400 instead of 413 | Test did not match reality | Low |
| 29 | A check failed because macOS paths have two names | Wrong check | Low |
| 30 | My bug-planting harness silently did nothing (zsh) | Wrong experiment | Low |
| 31 | The new rate limit stopped my own script (it works) | Proof by accident | Low |
| 32 | The type generator refused TypeScript 7 | Tool version conflict | Low |
| 33 | shadcn's setup quietly added the whole CLI as a dependency | Supply chain | Medium |
| 34 | Four small catches while building the layout (screenshot, dark mode, contrast, router) | Wrong measurement, side effects | Low |
| 35 | The newest test tools needed a newer Node than the machine had | Environment / end-of-life | Medium |
| 36 | Two mistakes in my own browser-test setup | Wrong tests | Low |
| 37 | Five login tests failed because of one line in my own test | Wrong test (tooling gotcha) | Low |
| 38 | The real rate limit stopped my real-backend test (and showed the screen handles it) | Proof by accident | Low |
| 39 | A redirect race lost the "session ended" notice, seen only in a real browser | **Real bug, found by the browser tests** | Medium |
| 40 | Five slips in my own test setup (fixtures, timing, equivalent mutants) | Wrong tests | Low |
| 41 | I repeated the `beforeEach` mistake from entry 37, so I made it a rule | Repeated mistake | Low |
| 42 | Small catches building Customers (a real duplicate warning, two same-named buttons, races) | Mixed | Low |
| 43 | My bug-planting harness judged by searching output text, and a test asserted "absent" before the page had drawn | **Weak checks found by a not-caught result** | Medium |
| 44 | Faded "old price" text failed the contrast rules, in a state my scans never visited | **Real accessibility bug** | Medium |
| 45 | Four real bugs found while building jobs (a backend gap, hover contrast, a hidden error, a double label) | **Real bugs** | Medium |
| 46 | A quick double tap sent a request twice (even creating two jobs), a loading screen said "nothing here", and four more catches managing jobs | **Real bugs** | High |
| 47 | A very long word ran four lists off the screen (found on the new Today page), plus two test slips | **Real bug** | Medium |
| 48 | An accessibility name that hid its visible words, long names breaking page titles, and a test that passed by timing luck (finishing visits and photos) | **Real bugs** | Medium |
| 49 | The office's photos and the service report: a delete test that read too early, new tabs the fake server could not serve, and one copy of the photo code instead of two | **Real bugs and slips** | Low |
| 50 | A bill could not be found from its job (a backend gap), a security advisory with no fix, and a fake server written in the wrong order | **Real finding** | Medium |
| 51 | The Money page: a loading bug repeated in a new code path, a backend gap again, and another project's server on my test port | **Real bugs and a slip** | Low |
| 52 | Technician pay: a spoken name that hid its visible words again, a harness that refused a broken baseline, and an equivalent mutant | **Real bug and lessons** | Low |
| 53 | WhatsApp reminders: an explanation that vanished with its card, a link checker built before it was needed, and a handled-elsewhere case | **Real bug** | Low |
| 54 | Reminder replies and wording: a long button pushed the phone page sideways, and "Saved." vanished with the form | **Real bug** | Low |
| 55 | Warranty lookup: no app bug; three wrong guesses in my own tests and one tool slip | Test slips | Low |
| 61 | The final pass: a stale checklist, two things only the policy test found (zod's eval probe and an import order), and a test that could not fail | Real findings | Medium |
| 60 | Polish: a clean scanner, five things only looking found (focus, text size, not-found wording, no error boundary, the worker and the pieces), and a test habit lazy loading broke | Real findings | Medium |
| 59 | Installable and offline: a header-dependent cache miss only a real browser showed, and the limits of faking offline | Real bug | Medium |
| 58 | Activity log and personal data: the long-name trap a third time, and four tests that could not tell a bug from a working screen | Real findings | Medium |
| 57 | Business details: a notice that outlived its truth, and an API description that was wrong (bills read the details live) | Real findings | Low |
| 56 | The team: a long name pushed a page sideways, a 20 px link, problems shown in rounds, and a fake server that drifted from the real one | **Real bugs** | Medium |

Each entry has the same shape: **What we saw → Why → How we fixed it → What stops it coming back → Lesson.**

---

## 1. The business was not what we assumed
**What we saw.** The project brief assumed customers on monthly, quarterly, or yearly *contracts*. After the first real conversation with the customer (his friend's business), the workflow was: site visit, measure rooms, quote by area, one job, bill with a 2-3 year warranty, pay. No recurring contracts.
**Why.** The brief was a hypothesis written before talking to the user.
**How we fixed it.** Backtracked on the data model before writing any code: dropped `contracts`, added `services` (price list), `jobs`, and `job_items`. Reminders changed from "visit due" to warranty-expiry and day-before confirmation. Yearly contracts were parked until a real customer asks.
**What stops it coming back.** Questions to the customer came before the schema, and the open assumptions are listed in [system-design.md](system-design.md) section 10.
**Lesson.** Talk to the user before designing. Changing a plan costs a conversation; changing code costs weeks.

## 2. Mac's Python 3.9 crashed on modern syntax
**What we saw.** `pytest` died on import: `TypeError: unsupported operand type(s) for |`.
**Why.** macOS ships Python 3.9, which doesn't understand `str | None`. 3.9 is also past end-of-life.
**How we fixed it.** Rebuilt the virtual environment on Python 3.13 (already installed) instead of rewriting the code for an old version.
**Prevention.** README says "Python 3.10 or newer".
**Lesson.** Pin and document the runtime version. Don't bend modern code to fit an old interpreter.

## 3. Docker port already in use
**What we saw.** The database container refused to start: `address already in use` on port 5433.
**Why.** My first check only looked at 5432. Your Mac's own PostgreSQL uses 5432, another container uses 5434, and 5433 was briefly taken too.
**How we fixed it.** Removed only our own half-created container and moved to port 5436. We left the other database and container alone.
**Prevention.** README and `docker-compose.yml` use 5436, bound to `127.0.0.1` only.
**Lesson.** Check the exact port you plan to use, and never stop things you didn't start.

## 4. Alembic couldn't find the app code
**What we saw.** `ModuleNotFoundError: No module named 'app'` when running the migration.
**Why.** Alembic runs from its own folder and didn't have `backend/` on its Python path (the same class of problem pytest had earlier).
**How we fixed it.** One line in `alembic.ini`: `prepend_sys_path = .`
**Lesson.** Tools that run your code need to be told where it lives.

## 5. Migration failed on `%I` in the SQL
**What we saw.** `only '%s', '%b', '%t' are allowed as placeholders, got '%I'` — the schema file never applied.
**Why.** The schema uses Postgres's `format('...%I...')` inside a `DO` block. SQLAlchemy's helper passed the SQL to the driver in a mode where `%` means "placeholder".
**How we fixed it.** The migration now sends the file through a plain database cursor with no parameters. The whole file runs inside one transaction, so a failure leaves nothing half-built.
**Prevention.** Rollback (`downgrade`) and re-apply were both tested, and a comment in the migration explains why.
**Lesson.** When a tool "helps" by interpreting your text, find the layer below it that doesn't.

## 6. The app's database role could touch Alembic's bookkeeping table
**What we saw.** Reading the roles after the first migration: `app_user` had access to `alembic_version`.
**Why.** A blanket `GRANT ... ON ALL TABLES` also covered a table the app has no business touching.
**How we fixed it.** Added `REVOKE ALL ON alembic_version FROM app_user`, rolled back to nothing, and re-applied to prove it.
**Prevention.** `test_app_role_cannot_touch_migration_bookkeeping`.
**Lesson.** Grant least privilege, then check what you actually granted. Blanket grants always over-reach.

## 7. First commit had the work email
**What we saw.** GitHub showed the commit under a different account.
**Why.** The commit was made with the work email from git config. GitHub links a commit to whichever account owns that email.
**How we fixed it.** Amended the commit with the personal identity and force-pushed with `--force-with-lease` (safe because it was the only commit and nobody else had cloned the repo). The old commit may stay reachable by its direct URL for a while.
**Prevention.** Check `git config user.email` for each repo before the first commit.
**Lesson.** Rewriting published history is a deliberate, confirmed step. Use the safest form of force.

## 8. Logout didn't really log out (design reversal)
**What we saw.** Not a crash. While explaining the design, I noted that a copied login cookie kept working for up to 12 hours after logout.
**Why.** We started with a signed token (JWT) in a cookie. A JWT is stateless, so the server can't cancel it before it expires. It was quick to build, and I knew it was the weaker choice for logout.
**How we fixed it.** Backtracked. After checking current industry guidance (server-side sessions are preferred for a first-party web app), we added a `sessions` table. The browser holds a random token, and the database stores only its hash. Logout deletes the row. We removed PyJWT, `SECRET_KEY`, and `users.token_version` (migration 0002, rollback tested).
**What stops it coming back.** `test_logout_kills_the_session_even_if_the_cookie_was_copied`, plus a test that the database never stores the raw token. Deliberately breaking the logout and the expiry check made those tests fail.
**Lesson.** Saying "this is weaker than it should be" out loud is what led to the fix. Changing a design after learning more is good engineering, not failure. Record why.

## 9. A command "succeeded" but changed nothing
**What we saw.** A rename command printed `0` and then a message saying everything was clean.
**Why.** macOS's `sed` doesn't understand `\b`, so nothing was renamed. My follow-up check was chained with `&&`, so the real check never ran and my own message lied.
**How we fixed it.** Used `perl` and re-checked the counts.
**Lesson.** Verify the effect, not that a command ran. Don't print a success message that doesn't depend on the check.

## 10. Swagger's "Try it out" login would have been refused
**What we saw.** Found while building the Swagger page, before the page was used. The CSRF check allows only listed origins. When you press "Try it out", the browser sends the API's own address as `Origin`, which wasn't listed, so login would return 403. I had even told you to log in through `/docs`.
**Why.** The CSRF protection and the docs page were designed separately.
**How we fixed it.** In development only, the API's own address is also allowed. Production has no `/docs`, and another website is still refused. Verified over real HTTP with the exact request Swagger sends.
**Prevention.** `test_login_from_the_apis_own_address_is_allowed_in_development` and the evil-origin test.
**Lesson.** Test the real user flow, not just the code path. Two good features can conflict.

## 11. Reactivating someone could have revived old sessions
**What we saw.** A deliberate-bug test (we remove a safety step and see whether a test notices) showed one test depended on the session clean-up in "deactivate".
**Why.** The `is_active` check alone already blocks a deactivated person's sessions. But if we only relied on that, *reactivating* them would bring every old session, including a stolen one, back to life.
**How we fixed it.** Deactivating also deletes all their sessions.
**Prevention.** `test_deactivating_cuts_access_at_once_everywhere` checks that no session rows remain.
**Lesson.** A safety step can look redundant until a later feature (reactivate) makes it essential. Mutation testing finds the reason a line exists.

## 12. A hidden NUL character caused a 500 error
**What we saw.** The real-server attack script sent a text containing `\u0000` in a phone or name. The server returned `500 Internal Server Error`. 66 unit tests had all passed.
**Why.** PostgreSQL text can't hold a NUL (0x00) character. Nothing validated for it, so the database failed and the user saw a crash.
**A red herring.** One probe also showed a "connection reset". We reproduced it alone, and the server was fine. My test client had reused a connection the server closed after the earlier 500. Not a second bug.
**How we fixed it.** Two layers: a reusable `SafeText` type that refuses NUL up front, and a safety net that turns any database "bad value" error into a clean 422 with no details leaked.
**Prevention.** Regression tests for login, team, and customers, plus the end-to-end script. Rule: every text field that reaches the database uses `SafeText`.
**Lesson.** Happy-path and unit tests miss hostile input. Probe with attacks. Reproduce a strange failure alone before blaming the server.

## 13. Bandit flagged SQL built with f-strings
**What we saw.** The static scanner raised 4 findings in the team code.
**Why.** An f-string inserted a fixed list of column names into SQL. Not injectable, so a false alarm. But it broke our own written rule, "no SQL built with string formatting".
**How we fixed it.** Wrote the column list out in each statement so there's no pattern at all. Added a test that fails on any f-string, `%`, or `.format()` inside a SQL call.
**Lesson.** A rule with exceptions erodes. Make it absolute and enforce it automatically.

## 14. The API said "saved" before it saved
**What we saw.** One check in the real-server script (a database lookup right after a successful create) failed about 1 run in 3. All 118 unit tests passed every time.
**Why.** The database transaction was committed in the cleanup step of a FastAPI "yield" dependency. FastAPI runs that cleanup **after the response is sent**. So the client got `201 Created` and the row appeared a moment later, and if the commit had failed, never. The in-process test client waits for the cleanup, so tests could never see it.
**What it could have caused.** A client creating a record and opening it straight away got a 404. A failed save reported as success. A deactivation answering "done" slightly before it took effect.
**How we found it.** We treated the flaky check as a real bug and ran the script 5 times with the response printed. It showed the API had correctly returned 201 but the row was missing. We then wrote a test that starts a real server and checks the database the instant each response arrives. It failed on 39 of 40 requests, so the race was real and big.
**How we fixed it.** FastAPI's `Depends(..., scope="function")`, wrapped as a shared `TenantDb`, makes the transaction commit **before** the response is sent. Every data-changing endpoint uses it.
**What stops it coming back.** The live-server test, plus a rule test that fails if anyone uses the plain `Depends(tenant_db)`. Four consecutive real-server runs then passed.
**Lesson.** Passing tests prove the tests pass. A flaky check is a bug report, not noise. Test against something that behaves like production.

## 15. Gaps found but not fixed yet
These came out of testing and are tracked in [security.md](security.md):
- **Lockout can be abused:** anyone who knows an owner's phone number can lock them out by guessing wrong. Partly mitigated (an owner can unlock team members). Needs IP rate limiting and an unlock path for the owner.
- **`CORS_ORIGINS` must be set in production**, or every login returns 403. Confirmed by test.
- **No request size limit:** a 2 MB body is read in full before being rejected.
- **No per-IP rate limit, no 2FA, no password reset.**
- **The 409 on a duplicate phone number** tells a logged-in owner that some business uses that number.
- **Nothing tested in a real browser over HTTPS** yet, because there's no frontend.

## 16. New tests failed in bulk because the test clean-up forgot a table
**What we saw.** After adding the price-list tests, 57 tests errored at once with `psycopg.errors.ForeignKeyViolation`, and 63 half-deleted test businesses were left in the database.
**Why.** The test helper deleted a hand-written list of tables when tearing down. It didn't know about the new `services` table, so deleting the business failed on a foreign key and every test left its data behind. The feature code was fine. One shared helper was wrong.
**How we fixed it.** The helper now has one list of every table with a business id, children before parents. We removed only the leftovers that matched our test names (`test-*` and `e2e-temp`), nothing else. We also fixed an arithmetic slip in one new test (two maximum-size lines already exceed the limit).
**What stops it coming back.** `test_test_cleanup_knows_every_table_that_has_a_business_id` reads the real database and fails, naming the missing table, whenever a new business table appears that the helper doesn't know.
**Lesson.** When many tests fail with the same error, look for the shared cause before touching any test. Keep a list like that in one place, and add a test that checks it against reality. Only delete data you can prove you created.

## 17. A "no leak" test matched a number inside an id
**What we saw.** A test that said "staff must never see the technician's pay" failed. The response showed the pay field was correctly `null`.
**Why.** The test searched the raw response text for `"650"` (the pay). A technician's *id* happened to be `5650`, which contains it. No leak, only a fragile check. It had passed earlier by luck, and would have failed at random.
**How we fixed it.** Checked the exact set of fields the response may contain, and the actual pay value. The technician-view test now asserts the exact field list too, so adding a money field by accident fails it, and ids can't collide.
**Lesson.** Don't test for the absence of data by searching for numbers in text. Test the structure. A flaky test is as bad as a flaky feature.

## 18. A deliberate-bug experiment silently never ran
**What we saw.** While proving the jobs tests could fail (breaking a rule on purpose and watching a test fail), one experiment printed a `SyntaxError` and then nothing, with no pass or fail line.
**Why.** My regex edit produced invalid Python, so the app didn't even load. The test step was skipped, and "no failure shown" could have been misread as "the tests didn't care".
**How we fixed it.** Noticed the missing result, did not count it as proven, and redid the experiment with a small mutation that loads. Added a line to every experiment that prints "mutated code loads fine". Then ran a second variant (warranty counted from the wrong date).
**Lesson.** Absence of a failure is not a pass. Make an experiment prove it actually ran.

## 19. A test expected the wrong answer, and the code was better
**What we saw.** A technician pressing "done" on their own job that the office had cancelled got a clear `409 "This job was cancelled."`. My test expected a 404.
**Why.** My expectation assumed a cancelled job would simply vanish from their list. But it is their own job, so a clear reason helps and reveals nothing sensitive. A job that is *not* theirs still returns the identical 404.
**How we fixed it.** Kept the code and corrected the test, then added the clear-reason message to the test. Recorded the rule: say why for your own job, say nothing for someone else's.
**Lesson.** When a test and the code disagree, decide which one is right before changing either.

## 20. A refactoring script silently skipped one step
**What we saw.** After moving the shared test setup into its own file, everything still passed, but a `grep` I ran to confirm the move showed the new `completed_job` helper was missing.
**Why.** The script was meant to insert the helper, but its condition was written backwards (`... is False`), so the insert never happened and nothing complained. Tests passed only because nothing used the helper yet.
**How we fixed it.** Added the helper directly and ran an import check.
**Lesson.** This is the same lesson as entries 9 and 18: after an automated edit, check that the change is really there before moving on. "No error" is not proof.

## 21. The real-server script crashed while counting its results
**What we saw.** Every check printed PASS, then the script died on the very last line with `unsupported operand type(s) for +: 'int' and 'str'`.
**Why.** One check ended with the payment timestamp, so it returned a text value instead of true or false, and the tally tried to add text to a number.
**How we fixed it.** The checker now turns every result into a real true or false. A check that computes a value is judged on whether it is truthy.
**Lesson.** A test harness is code and can have bugs too. It crashed *after* the checks, which is exactly why a crash at the end must not be read as "mostly fine". I re-ran it fully and got the clean tally.

## 22. A zero total came back as "0" instead of "0.00"
**What we saw.** A test for a technician with no completed jobs expected `"0.00"` and got `"0"`. Every other amount in the API has two decimals.
**Why.** The summary query used `COALESCE(sum(...), 0)`. When there is nothing to sum, `sum` is empty and the fallback is a plain integer `0`, which loses the two-decimal format.
**How we fixed it.** Cast the totals to `numeric(12,2)` so a zero is `0.00` like everything else. The test stayed as written.
**Lesson.** A test that expects the *same format everywhere* finds real inconsistencies. It only showed up because I wrote a test for the empty case. Always test "nothing there yet".

## 23. Two checks I wrote were wrong, and one repeated an old mistake
**What we saw.** The real-server script failed two checks right after I added payouts, and one unit test failed on a typo.
**Why, each:**
- **"Summary lists technicians only":** I expected exactly the four technicians I had made. The earlier mass-assignment probe had also (correctly) created a fifth technician named "Mass". The code was right. I now compare against the technicians that really exist in the database.
- **"Technician sees no pay":** this searched the response text for numbers like `650` and `700`. That is the same fragile pattern as entry 17: ids, phone numbers and timestamps are full of digits. I could show such a match is *possible*, but not prove it was the cause of that run, so I did not claim it. I replaced the check with one on the response's exact fields, which proves the point properly.
- **A unit test used `LIKE '%pay%'`** which doesn't match `technician_paid`. A typo in the test.
**How we fixed it.** Changed all three checks, not the code, after confirming the code behaved correctly in each case.
**Lesson.** Fixing a check is only honest after you have shown the code was right. And when I make the same mistake twice (entry 17), that is a sign to stop reaching for text searches at all.

## 24. One test errored once during a slow run and never again (explained: the laptop was asleep)
**What we saw.** A full test run finished with `419 passed, 1 error` (normally 420 passed). It took about 150 seconds instead of about 80, and its log had "connection failed" lines from the database driver. The error was in set-up of a customers test that no one had touched.
**What we checked.** The same test passed on its own. The database container had been up 20 hours, with 1 connection out of 100 in use and nothing in its log: no restarts, no "too many connections". Then four more full runs and a real-server run were all clean (420 passed each time, 227 of 227 checks).
**Likely cause, not proven.** The run spanned midnight, and the laptop may have slept or Docker's network forwarding may have paused for a moment. That fits the slowness and the connection-failure lines, but I have no direct evidence, so I am recording it as *unexplained*, not as "environment". I did not change any code.
**What would change my mind.** If it happens again, especially when the machine has been awake and busy, treat it as a real bug first (look at connection handling and the 100-connection limit) and capture the full error text, not only the summary line.
**Lesson.** My earlier rule was "a flaky result is a clue". The honest follow-up is to investigate, *and* to say plainly when the investigation doesn't find a cause. Record what you checked, what you ruled out, and what would reopen it.

**Update, 2026-12-18: explained.** The macOS power log shows the laptop was in deep sleep from 20:44:57 on 17 December, with only short "dark wakes" (the screen off, a few seconds of background work). The slow run **finished at 21:35:50, the very second the machine went back to sleep**, right after a 32-second dark wake. The tests were running while the machine was mostly asleep and Docker's network was only intermittently awake. That accounts for the slowness, the "connection failed" lines, and one test losing its connection. It was not a bug in the payouts code.
**What the investigation was still worth:** it made me ask what the app does when the database really does disappear. That experiment found entry 25, which is a genuine fix. For long runs on a laptop, use `caffeinate -i pytest` so the machine cannot sleep mid-run.
**Lesson (revised).** "Unexplained" was the right label on the day, and it was worth finishing the job: look for hard evidence (here, the system's own sleep log), not just plausible stories. Once the evidence showed the cause, the useful follow-up was to harden the app for the same failure in production.

## 25. With the database frozen, a request hung forever
**What we saw.** After the sleep explanation (entry 24), I tested what the app does when the database really disappears. I started a real server, logged in, then **froze the test database container** (the worst case: connections stay open but nothing answers). The first request that needed the database got **no answer at all in 60 seconds**; I gave up waiting. A request after that got a clean 503 after 5 seconds, and everything recovered by itself when the database was unfrozen.
**Why.** I had already added a 5-second connect limit and a 15-second query limit. But the connect limit only covers *new* connections, and the query limit is enforced by the database server, which is exactly what was frozen. A request using an already-open connection therefore waits forever. Our endpoints run in worker threads, and a thread blocked on the database can't be cancelled.
**How we fixed it.**
- A database failure now becomes a clean **503** with a plain "try again" message, and the error text goes only to the log.
- A **request time limit** answers 504 when the work takes too long. It stops *waiting* instead of trying to cancel, discards whatever the stuck work eventually sends, and sits innermost so the 504 still has the security headers.
- The experiment was rerun with the fix: the first frozen request now gets **504 in 6 seconds** (30 in production), the next gets 503, and after the unfreeze the next request works and the login is still valid.
**What stops it coming back.** Tests: a stuck request gets a 504 quickly and its late result is discarded; normal requests and errors are unaffected; the limit is installed in the real app; an unreachable database fails fast and becomes a clean 503 that leaks nothing; a runaway query is cancelled. I also broke the middleware two ways to prove those tests notice.
**Lesson.** Passing tests didn't show this. Breaking the real thing did. A time limit only protects you where it can actually be enforced. And the investigation of a one-off I couldn't explain led to the most valuable fix of the day.

## 26. Two things in my experiments and checks were wrong
**What we saw.**
- **The first "database refusing connections" experiment tested nothing.** It requested `/auth/me` with no cookie, which answers 401 *before* touching the database, so "fast" proved nothing. I noticed the answer was a 401 instead of a 503, said so, and redid it with a login attempt, which does need the database: a clean 503 in 0.1 seconds.
- **A privacy check failed for a silly reason.** It asserted the customer's phone number was not on a payout receipt, but in my script the *business* had been given the same phone number as the customer, and the business phone belongs in the header. The unit test for the same rule passed. Rather than just edit the check, I replaced it with a customer who has a unique phone and address ("Sentinel"), so a match could only come from the receipt.
**Lesson.** An experiment that can't fail proves nothing: check that it exercises the thing you mean to test (compare with entries 9, 18, and 20). And when a check fails, show the code was right before changing the check.

## 27. Three of my reminder tests expected the wrong thing
**What we saw.** The first run of the new reminder tests had 3 failures out of 74. In each, the app was right and my test was wrong.
**Why, each:**
- **Brace escaping:** I expected `{{date}}` to stay as typed. Our scheme fills any `{known_blank}` it finds, so the inner `{date}` was filled in and the outer braces stayed. There is no escaping, which is simple, consistent, and harmless. I changed the test to check what matters: text that looks like code is never run.
- **Sorted list:** I read `list[0]` as "the first reminder I made" after adding a second one. The list is sorted by date and the new reminder was earlier. I now look the original up by id.
- **"Shorter than the lead time":** I used a 24-month warranty with a 365-day lead and expected "due today". 24 months is longer than 365 days. I used a 1-month service.
**How we fixed it.** Changed the tests, not the code, after checking each against the rule it was meant to prove.
**Lesson.** Write the rule in one sentence before writing the test, then check the test against the sentence. All three mistakes were me assuming something the rule never said.

## 28. An oversized chunked request got a 400, not the 413 I promised
**What we saw.** The real-server script failed one check: a too-large body sent *in chunks* (no declared length) came back as 400 "There was an error parsing the body". Declared-length oversize was a correct 413. The unit test for the chunked case had passed.
**Why.** The unit test used a tiny probe app whose handler read the body directly. On a real JSON route FastAPI reads the body inside its own `try`, catches *any* exception (including the "too big" stop my guard raised) and answers 400 itself, so my 413 never got out. The request was still refused and never processed, but the answer was wrong and the test didn't look at a real route.
**How we fixed it.** The guard now remembers that the limit was exceeded, throws away whatever the app answers, and sends the 413 itself.
**What stops it coming back.** A pytest on a real JSON route with a chunked body; I removed the fix on purpose and watched exactly that test fail (and printed "mutated code loads fine" first, per entry 26).
**Lesson.** A probe app is only as honest as it is similar to the real thing. The same guard needs a test through the same framework path real requests take.

## 29. One check was wrong because macOS paths have two names
**What we saw.** "A path-traversal file name has no effect" failed although nothing bad had happened. **Why.** The check asked whether the uploads folder was a parent of each saved file, but the temp folder is `/var/...` while its resolved real path is `/private/var/...`, so the comparison could never be true. **Fix.** Compare against the resolved folder. **Lesson.** When a security check fails, prove whether the code or the check is wrong before touching either (entries 23 and 26 again). Here a 10-line diagnostic showed the check was wrong.

## 30. My bug-planting harness silently did nothing
**What we saw.** I planted 21 deliberate bugs, one at a time, to see whether the tests notice. The first run reported nothing, which looked like "all caught". But the line "mutated code loads fine" never printed. **Why.** The shell on this Mac (zsh) does not split an unquoted `$LIST` into words, unlike bash, so the file copy failed and no bug was ever planted. **How we fixed it.** Listed the files explicitly and re-ran: 20 of 21 were caught. The 21st ("a password reset does not clear the lockout") was reported as "experiment did not run" because my search pattern didn't match the code; I fixed the pattern and it was caught too. **Lesson.** An experiment must prove it ran. "No failures" is only evidence when something printed that the change was really applied (entries 9, 18, 20, 26).

## 31. My own end-to-end script was stopped by the new rate limit
**What we saw.** After adding the login rate limit, the old script's 30-guess brute-force test got 429 responses. That was the limit working, and it caught my own script. The script now starts its servers with very high limits, and one extra server runs with a tiny limit (3 logins a minute, 2 KB bodies) to prove the guards really act on a live server.

## 32. The type generator refused the TypeScript version the scaffold picked
**What we saw.** Installing `openapi-typescript` failed with a peer-dependency conflict: the new Vite project came with TypeScript 7, and the generator needs TypeScript 5. npm suggested `--force`.
**Why.** TypeScript 7 is a full rewrite; many tools that use TypeScript's own code have not caught up. Forcing the install would have hidden the mismatch and might have broken the generator later in a confusing way.
**How we fixed it.** Pinned TypeScript to 5.9.3 (the last 5.x). Its main benefit in 7 is speed, which does not matter for an app this size. Build, lint, type generation and a deliberate-mistake test all pass.
**What stops it coming back.** The version is pinned exactly in the lockfile, and the reason is in tech-decisions.
**Lesson.** When a package manager refuses, read why before forcing. A peer-dependency error is usually a real warning, and "newest" is not always "most compatible".

## 33. shadcn's setup quietly added its whole command-line tool as a dependency
**What we saw.** After `shadcn init` I reviewed the diff, as promised. Two things stood out: a helper file importing `cn` from an npm package named `cn`, and `shadcn` itself listed as a runtime dependency. The production dependency tree had grown to 224 top-level packages (a ~1,000-line tree) for what is only a button and a CSS file.
**Why.** The new CLI wires the generated CSS to a file inside its own package, so it must stay installed. The `cn` package is real: published by the shadcn maintainer from the shadcn-ui organisation. I checked the repository, maintainer and contents instead of assuming either way.
**How we fixed it.** Kept `cn` (first-party), ran `shadcn eject`, which copies that CSS into our file and removes the dependency: 224 to 90 top-level packages, audit clean. Also moved build-only packages (Tailwind, animation CSS) to devDependencies so they cannot be mistaken for shipped code.
**What stops it coming back.** The pinned CLI version, the rule "read every file and package a generator adds before committing", and the lockfile diff in review.
**Lesson.** Generators save time but also decide your dependencies for you. Look at the dependency list after running one, not only the code it wrote.

## 34. Four small catches while building the layout
- **My phone screenshot was wrong, not the app.** The first phone image showed a cut-off button and a missing tab. Headless Chrome will not make a window narrower than about 500 px, so it drew 500 px and cropped to 390. I rendered the app inside a true 390 px and 360 px frame instead and it was correct. Lesson: when a result looks wrong, check the measuring tool before the thing measured (entries 23, 29).
- **Deleting the dark-mode rule changed behaviour.** Without it Tailwind follows the phone's own dark setting, while our colours are light-only, so some components would have looked broken for anyone with a dark phone. I restored it tied to a `.dark` class nothing sets.
- **Contrast I could only judge by eye.** I computed the real contrast ratios and two failed AA (error text on soft red 4.14, input border 2.47). Fixed to 4.9 and 3.35.
- **A package manager refusal was correct.** react-router 8 needs Node 22.22+; our setting `engine-strict` blocked it. I used 7.18.8 and noticed in passing that Node 20 itself went end of life on 30 April 2026.

## 35. The newest test tools needed a newer Node than the machine had
**What we saw.** Checking before installing, Vitest 5, jsdom 31 and the accessibility checker all required Node 22.12+ (jsdom 22.22+), and the machine had Node 20.19. A web search confirmed Node 20 had also reached end of life on 30 April 2026, so it gets no more security patches.
**Options.** (a) Stay on Node 20 with older tool versions: works, but we build new work on an unsupported runtime. (b) Install Node 24 LTS next to Node 20 with nvm. The choice was the owner's (it changes their machine), so I asked; they chose (b).
**How we fixed it.** `nvm install 24` (checksum verified) and `frontend/.nvmrc` plus `engines`, so only this project uses it; the machine's default and other projects are unchanged. Side benefit: react-router 8 now works.
**Lesson.** Read the Node requirement of a tool before installing it, and when the fix changes someone's machine, ask. `engine-strict` (entry 34) turned a confusing failure into a clear message.

## 36. Two mistakes in my own browser-test setup
- **The fake API ate the app's own files.** First run: 66 of 72 browser tests failed, all with "main not found" (a blank page). My fake-API pattern `**/api/**` also matched the app's own source file `/src/api/client.ts`, answered it with "404", and the app never started. Fix: match only addresses that start with `/api/`. The failing pattern was obvious once I read the first error instead of the long list (entry 26: read the first failure).
- **A bug-planting experiment that could never fail.** One of my 11 deliberate bugs (removing `end: true` from the Home tab) was not caught, and the reason was not a test gap: React Router already treats a link to `/` as current only on exactly `/`, so the change did nothing. A change with no effect cannot be caught. I replaced it with a real bug (Customers no longer current on its sub-pages), which the tests caught.
**Result.** 11 of 11 real bugs caught by the tests (leaking server detail, wrong 401 rule, technician seeing Money, raw HTML title, 36 px buttons, bottom bar on tablets, a too-wide page, a dead skip link, a font from another site, pale helper text), and all files restored identical.
**Lesson.** When an experiment is "not caught", first ask whether the planted change actually changes behaviour.

## 37. Five login tests failed because of one line in my own test
**What we saw.** The login screen worked (I could see it), but 5 of its unit tests failed with the mocked error itself as the failure message, for example `ApiError: Invalid phone or password.`, with no useful stack. The one failure test that used a "once" mock passed.
**How I found it (the order matters).** I did not guess further after two wrong theories (eager promise creation; the `restoreMocks` setting). I proved the app was fine (a temporary log showed the `catch` ran to its end), proved Vitest was fine (a three-line scratch test), then recorded every call to the mock **with its call stack**. Call number 2 came from Vitest's own runner, not from the app.
**Why.** My line `beforeEach(() => mockLogin.mockReset())` returns the mock (because `mockReset()` returns it), and Vitest treats a function returned from `beforeEach` as a *cleanup function* and calls it after the test. That extra call made the persistent mock reject with nobody listening.
**How we fixed it.** Braces, so nothing is returned, with a comment saying why.
**Lesson.** A one-line arrow function returns its value; in test hooks that can be a bug. And when a failure carries no stack, record who calls the thing instead of reasoning about it. The countdown test also failed for a test-only reason (jumping a fake clock 2 seconds lets only one tick run); stepping one second at a time matches a real clock.

## 38. The real rate limit stopped my real-backend test, and showed the screen handles it
**What we saw.** The first real-backend run: 7 of 8 passed. The failing one showed "Too many attempts. Please wait 54 seconds and try again." on screen where the test expected the generic message.
**Why.** Both browser sizes share one address, and together they made more than the backend's limit of 20 logins a minute, so the real server answered 429. The screen showed it exactly as designed (message plus countdown). My test had also given both sizes the same lockout account, so the second run would have tested an account already locked by the first.
**How we fixed it.** The throwaway test server runs with a higher login limit, and each browser size gets its own lockout account. The default limit stays covered by the backend's tests.
**Lesson.** Real systems push back on tests the way they push back on attackers. Read the failure before raising a limit, here it confirmed the intended behaviour.
**Also this step.** My first deliberate-bug harness flagged "experiment invalid" for removing the password-clearing line: deleting it left an unused variable, which fails the build, so nothing was tested. I redid it with a change that compiles. 12 of 12 login bugs were then caught, including a password saved to storage, cookies sent to any site, small text that makes phones zoom, a server message rendered as HTML, and a locked account being revealed.

## 39. A redirect race lost the "session ended" notice, seen only in a real browser
**What we saw.** The browser test for an expired session reached the sign-in page but without the notice "Your session ended". The unit test for the same behaviour passed.
**Why.** Two parts of the app both reacted to "nobody is signed in": the route guard redirected to sign-in, and the session code also navigated there (with the notice). Which redirect won depended on the order two effects ran in and how the browser's history updates, which differs between the test router (in memory) and a real browser. The unit tests used the in-memory router, so they could not see it.
**How we fixed it.** One owner for the decision. The session code now records *why* nobody is signed in (visitor, expired, signed out), and the route guard does the only redirect, carrying that reason. Unit tests, 174 browser tests and the real-backend tests all pass on it.
**What stops it coming back.** Browser tests for the expiry notice (fake API and real backend), and a rule written in the code: never let two components navigate for the same event.
**Lesson.** The same lesson as entry 14, again from a different corner: a test double (here a router) can hide a bug in how things really order themselves, so the important flows need a test in the real thing.

## 40. Five slips in my own test setup
- **A fake API that was only installed when a test asked for it.** Two tests forgot to ask, so their calls went to the real proxy. Fixtures are lazy. Now the fake API is an "auto" fixture, installed for every test.
- **A test pressed Tab before the page existed.** The app now shows "Checking your sign-in…" first, so the skip-link test pressed Tab too early. It now waits for the page.
- **A helper raced the login request** (real-backend tests): it clicked Sign in and immediately loaded the next page. It now waits for the server's answer.
- **A bug-planting experiment that changed nothing.** Removing the `//evil.example` check did not matter because a second, independent check also blocks it, so there was nothing to catch. I removed both and the test caught it. (Same idea as entry 36: ask whether the planted change really changes behaviour.)
- **Three experiments that did not even compile** (my planted bug broke the build or narrowing), so nothing was tested. The harness flagged each as "invalid" and I redid them with changes that compile.
**Result.** 15 of 15 session bugs caught: signed-out visitors seeing private pages, any role opening any screen, the cache not wiped on sign-out, sign-out never telling the server, `//evil.example` and backslash redirects, a failed sign-out pretending to work, the notice never shown, no re-check on return, technicians getting the office menu, a password left on screen, a weaker minimum than the server, 4xx answers being retried, sign-out remembering the page, and signed-in people still seeing the sign-in form.

## 41. I repeated the `beforeEach` mistake from entry 37, so I made it a rule
**What we saw.** Writing the overview tests, two of them failed with the mocked error itself as the failure, exactly like entry 37. This time I recognised it within a minute: `beforeEach(() => mockFetch.mockReset())` returns the mock, and Vitest runs a returned function as cleanup.
**Why it happened again.** A note in a journal does not stop the same one-line habit; I wrote the same arrow-function shorthand out of habit.
**How we fixed it.** Braces, and then a **rule test** that fails if any test hook returns a value (`codeRules.test.ts`). It found three older hooks that returned something; all are now braced. Planting the bad line again made the rule fail, as it should.
**Lesson.** If I make the same mistake twice, write a test for it. (Same as the backend's rule tests: problems 6, 13, 14, 16.)

### Smaller things this step
- **Link names ran together** ("visits todayScheduled…"): label and hint were separate blocks with no space between them, which some screen readers read as one word. Added an explicit space.
- **My first test expected the wrong grouping** for a 16-digit amount (I counted by hand wrongly); the code was right. I re-derived the rule (last three digits, then pairs) and fixed the test.
- **The second real-backend run collided with the first** (same business, same service name). Test data now has a unique name per run, and a failed setup call prints the server's answer.
- **All 15 planted bugs were caught, each on the first try**: staff shown technician pay, western grouping, a made-up number for a bad amount, money through floating point, wrong order, no all-clear message, loading not announced, old numbers dropped on a failed refresh, "1 overdue jobs", wrong link, a thumb-too-small button, and each of the three code rules.

## 42. Small catches building Customers
- **My own test tripped the new duplicate warning, for real.** The second run of a real-backend test (the desktop size, in the same business) used the same phone number as the first, and the form correctly stopped to ask "Is this a different person?". The feature worked; my test data did not. Every run now uses a fresh number. It is a small proof that the warning fires against a real database.
- **Two buttons with the same name.** The search box's X and the "nothing matched" message both said "Clear search". Two identical names confuse screen-reader users and tests alike. The message button now says "Show all customers", which also says what it does.
- **Two more timing races in my own tests**, both of the form "do the next thing before the last one finished": typing into the search box before the page had returned to the list, and (earlier in the project) loading a page before sign-in completed. The fix is the same: wait for the thing you depend on.
- **Three planted bugs did not compile** (removing a line left an unused variable), so the harness reported them as invalid instead of "caught". I redid them in forms that compile. Of 17 real experiments, all 17 were then caught: no debounce, no Show more, Show more after a short page, notes shown in the list, a call link from any text, no duplicate warning, a partial number counted as a duplicate, the phone not cleaned, names of any length, control characters allowed, the list not refreshed after adding, opt-out never saved, double submit, server field reasons dropped, small text on tablets, a search that cannot be cancelled, technicians allowed into the screens.

## 43. A not-caught result exposed two weak checks of mine
**What we saw.** Planting 18 bugs in the customer page, two (D7 and D16) came back "not caught". I did not accept that or write them off.
**D7 was caught all along; my detector was weak.** Run by hand, it broke seven tests. The harness decided "caught" by looking for the words "failed", "FAIL" or "×" in the last 25 lines of output, and with many failures those lines can be just a dump of page HTML. **Fix:** the harness now uses the test command's exit code, the one signal that cannot be fooled. I then re-ran all 18 with it. I also checked the earlier rounds: a "caught" from the old method could only be false if a passing run printed those words, and no test title selected in those rounds contains them, so they stand.
**D16 was genuinely not caught, by a vacuous browser test.** "Saved." coming back after a reload should fail a test, but the test asserted the notice was *absent* right after `reload()`, while the page was still on "Checking your sign-in…". Absent means nothing before the page has drawn. The unit test caught the bug; the browser test passed for the wrong reason. **Fix:** wait for the page to render, then assert absence. The same slip existed in step 9's "Added …" notice test. Both fixed, and both planted-bug twins are now caught.
**Lesson.** "Not caught" is information, not a nuisance: it was a weak tool once and a weak test once. And never assert absence without first proving the page has rendered.

### Smaller things this step
- **One intermittent real-backend failure** (1 of about 7 full runs; 40 isolated repeats and 3 more full runs were clean). I could not reproduce it, so I am not claiming a cause. The only plausible source I could find was my random phone generator, which could rarely give two customers the same number; it now uses a counter and cannot repeat in a run. Failure traces are kept, so if it returns it will be diagnosable.
- **The laptop went to sleep mid-run** (one real test "took 9.3 minutes"), as in entry 24. Long runs now use `caffeinate -i`.
- **The real server answered 429 to my tests** (the general limit of 600 requests a minute per address), because they create dozens of records. The limit works; for the throwaway test server only it is raised.
- **The erased-customer test exposed a screen that could not work:** an erased customer has no phone, so the form could never be saved. Instead of bending the test, the screens now recognise erased customers and say so.
- **Wrong kind name in a test** (`confirmation` instead of `job_confirmation`), and **two tests that matched too loosely** (a case-insensitive text match that also hit a label; a lone "the link" when a row now has two links).
- **19 of 19 planted bugs caught** (an edit sending every field, an emptied field sent as text, spaces counted as changes, a customer told they duplicate themselves, duplicates looked for when the phone is unchanged, Save on before any change, "abc"/"1e5" accepted as an id, the WhatsApp button sending the wrong value, the list not refreshed, an erased customer offered Edit and WhatsApp, visits oldest first, a wrong "days left", the call link under the card's tap area, only the name tappable, "Saved." returning on reload, stale data after an edit, the notes label losing "only the office sees these", and the list's "Added" notice returning on reload).

## 44. Faded text failed the contrast rules, in a state my scans never visited
**What we saw.** The accessibility scan of the technician-pay test failed with a colour-contrast violation, in a state I had not meant to test: the moment after the owner clears the technician choice, while the new price is still loading.
**Why.** While the next price is worked out I kept the old one on screen and showed it faded (60% opacity) so people would not trust it. Faded text fails the minimum contrast, so for that moment a person with low vision could not read the price properly. The customer list (step 9) did exactly the same while a search loads. My scans had only ever run on settled screens, so neither was caught.
**How we fixed it.** Text stays at full contrast. "Updating…" (or "Searching…") is said in words next to it, and the section is marked busy for screen readers. Then I added scans taken **during** loading (a deliberately delayed server answer) for both screens, and a planted bug that removes the words, so this cannot slip back.
**Lesson.** Accessibility is not only a settled-state property. Scan the in-between states too (loading, updating, error), and say a state in words, not only by fading or colour.

### Smaller things this step
- **An equivalent mutant with two guards.** "Staff are offered the technician choice" was not caught by my first bug, but the reason was good: the screen checks the role *and* the team list is only requested for the owner, so removing one guard changed nothing. I removed both and the tests caught it. Defence in depth means one planted bug is not enough to test it.
- **Three experiments that did not compile** (a removed line left an unused variable), redone in compiling forms; the harness reports these as invalid, not caught.
- **macOS quirk in my keyboard tests:** an arrow key on a focused drop-down opens it instead of changing it. The tests now choose the option directly and use the keyboard for the rest. A second test focused nothing before pressing Tab (selecting an option does not move focus).
- **Test selectors too loose again:** two "status" regions while a list loads, and a hostile-name search that matched the other screen size's service too. Both now filter on what they mean.
- **The suite is now two screens bigger, and a long real run needs `caffeinate`** (the laptop slept once earlier).
- **20 of 20 planted bugs caught** (a third decimal accepted, a rate above 1,000 accepted, a 1,200-month warranty, "2.5" counted as a price change, the price-change note shown when nothing changed, staff offered Add and Edit, staff allowed on the add page, staff offered the technician choice, technician pay shown to staff, stale pay after clearing the choice, an area of 500,000 accepted, a bad area sent to the server, the screen adding lines up itself, no pause before asking, no cancelling of slow requests, the price list not refreshed after adding, nothing saying "updating", small drop-down text, a duplicate name not shown under the name, switched-off services not editable).

## 45. Four real bugs found while building jobs
1. **A backend gap that blocked staff.** Staff may create and schedule jobs, but the only way to list technicians was the owner-only team list (it carries pay). I added `GET /technicians` (id and name only) with tests, planted-bug checks and live-server checks, before the screen depended on it. The lesson is to read what the backend offers each role *before* designing the screen: the gap showed up in the first read.
2. **Primary buttons failed contrast on mouse hover.** A browser scan taken while the mouse still rested on the Save button reported 4.49:1 against a 4.5:1 minimum: the hover colour mixed the green toward white. Every green button had it. Fixed with a darker hover colour (a design token), and a test that hovers a primary button and scans. Found only because a test happened to leave the pointer there: hover is a state, so scan it.
3. **A server error with nowhere to appear.** When the server refused a job because the customer had been erased, the message was set for the customer field, but a chosen customer was shown as a card that never displayed errors. The person would have pressed Save and seen nothing. A unit test for exactly that refusal found it; the card now shows it.
4. **A search box labelled twice.** The customer search had its label attached to the input and also used to name the section around it, so assistive technology (and the tests) found two things with that name. Removed the second.
### Smaller things this step
- **A test that only worked on one date.** The "Today button" test passed even with a planted bug that used the phone's clock, because my pretend business "today" happened to equal the real date on this machine. The test now sets the phone's clock to a different day.
- **Four planted bugs did not compile** (an unused variable), redone in compiling forms; **three tests had loose matches** (a name that also matched a call link, the page's own address matched as an API call, a "Nothing is saved" line that moved out of its card).
- **23 of 23 frontend planted bugs caught**, and 7 of 7 backend: a past date accepted, dates a year out accepted, a technician alone scheduling the job, hand-over text trusted, 200 lines trusted, erased customers offered, a server reason invisible, search from one letter, a technician id sent when none chosen, empty notes sent, technician pay shown on the form and to staff, double saving, lists not refreshed, no date limits, Today from the phone's clock, Tomorrow two days ahead, a date problem shown at the top, an erased customer offered New job, "Make a job" offered while the price was stale, paler hover, a too-small tap target; and on the server: other businesses' technicians leaking, inactive ones shown, pay and phone included, staff refused, technicians allowed in, the owner and staff listed, not sorted.

## 46. A quick double tap sent a request twice, and a loading screen said "nothing here"
1. **A quick double tap could send the same request twice.** The browser test double-clicked "Yes, cancel this job" and the fake server saw two cancel requests; the second would have been refused and shown an error for a job that had in fact been cancelled. The cause: "disable the button while saving" only takes effect after the screen has redrawn, and a very fast second tap lands before that. **The same weakness was already in step 12's New job form, where a double tap could have created two jobs.** Every earlier "cannot be pressed twice" test clicked after the button showed "Saving…", so it could not see this. Fix: a small lock (`useOneAtATime`) that closes the instant it is taken, used by cancel, confirm, the edit form and the new-job form. A unit test now presses twice inside one screen update, and the lock is proven to open again after a failure. **Lesson: a test must press faster than the screen can redraw.**
2. **A loading view said "No visits tomorrow."** Switching view keeps the last list on screen while the next one loads (so the page does not jump). When that last list was empty, the page took "empty" to mean the new view was empty too, and showed its "nothing here" sentence while still loading. A real browser step ("Updating…" while loading) found it. Now an empty old list counts as loading.
3. **The cancel question failed the contrast rules (4.17 against 4.5).** A red button on a pink box. The question now sits on a plain background.
4. **Two accessibility scans failed for a reason that was not a real problem, and one that looked like one.** A scan taken the instant after a tap measured a button half-way through its colour fade (3.46:1). The scan helper now waits for the screen to apply the change and for animations to finish. I proved it was timing, not contrast, by printing the element and its colours before changing anything.
5. **My new Home links had left an old test behind**, and the first real-backend run failed twice on my own test wording ("1 visit" is singular; "Done" matched a badge and a heading). Fixed in the tests.
6. **A leftover dev server from a run I had timed out held the port** and made the next runs fail at startup. I checked it was mine (the project's own `vite`, parent `npm run dev`, started by my earlier run) before stopping it.
### Planted bugs for this step
- **37 of 37 caught** (36 first, plus one added). The first round caught 30, **missed 4** and had 2 that did not compile. The misses were all real: nothing tested that a change refreshes the jobs list, Home, the job page and the customer's visit list (a new unit test now does), and a missing "lock opens again after a failure" test for the confirm button. Both invalid ones were redone in compiling forms. The server's reason landing under the right field was also weak (the text only had to appear *somewhere*); now it must be the technician or date box's own description.

## 47. A very long word ran four lists off the screen
1. **What we saw.** The first browser test of the technician's Today page typed one very long word (a name, an address and a note with no spaces) and the page grew **1,690 pixels wider than a phone**, so the person would have had to scroll sideways. Nobody types that on purpose, but a pasted web address, a long area name or an odd note does the same.
2. **Why.** Two causes, both about how layout shrinks things. (a) A list laid out as a one-column grid does not let a card become narrower than its longest unbroken word, even with word-wrapping on; the column has to be told it may shrink (`grid-cols-1`, which means "one column that can be as narrow as needed"). (b) A line made of an icon and a text (a flex row) has the same problem: the text part needs `min-w-0`. **The same list pattern was already in the customers, price list and jobs lists, and none of their tests used a long word.** The bug was real in three finished screens before it was found on the fourth.
3. **How we fixed it.** `grid-cols-1` on all four lists and `min-w-0` on the address text. Each list has a long-word test on every screen size now.
4. **What stops it coming back.** A browser test per list with a 180-character word, checked on phone, small phone, tablet and desktop, and a deliberate bug that removes each fix to prove the test fails without it.
5. **Lesson.** Test with the worst text a person could paste, not only with sample names. A bug found on the newest screen may already be on the old ones: look for the pattern, not just the instance.
### Smaller things this step
- **A count that was off by one in the test, not the app.** In development the page asks the server twice on first load (the framework deliberately mounts it twice to catch mistakes), so a test that expected exactly two calls after a refresh saw three. The test now counts the difference.
- **A sloppy date check of mine** matched both the date and a phone link; replaced with the date's own pattern, plus a check that every visit shown is for the server's "today".

## 48. Finishing a visit and photos: two real bugs, and tests that passed by luck
1. **A button whose spoken name hid its visible words.** The "Finish this visit" link on each card was given a longer spoken name, "Finish the visit to Customer 1", to say whose visit it is. A screen reader user hears that, but a voice-control user who says what they *see* ("click Finish this visit") would not match it: the rules (WCAG 2.5.3, "label in name") require the visible words to be part of the spoken name. The browser scan caught it. Fix: the name now starts with the visible words, "Finish this visit: Customer 1". **Lesson: a clearer name for a screen reader must still contain what is on the screen.**
2. **A long name in a page title ran 1,893 pixels off the screen.** The shared page title had no rule for breaking a very long word, so every page using it was at risk (the visit page showed it first). The same page's customer link (an `inline-flex` link whose text could not shrink) had it too. Both fixed, with a long-name test on the visit and job pages. (This is the same family as entry 47: look for the pattern.)
3. **A "one at a time" test that passed by luck.** Photos are meant to go up one at a time, and the test checked the order start-end-start-end, but with the upload mocked as instantly finished, sending all at once happened to produce the same order. The deliberate bug "send them all together" was NOT caught. Fix: each pretend upload now takes a moment and the test checks that no two were ever on their way together.
4. **Other deliberate bugs that were not caught, each a real gap in a test:** nothing checked that the day's list is marked out of date after finishing (the browser test opened the visit directly, so there was never a cached list to go stale: it now opens from the list); nothing checked that one visit's photos never show on another (a test now opens one visit, then another); the "server says it was already finished" path had no test that the screen catches up; and the upload time limit had a test, but my harness had not run the folder it lives in. Two experiments did not compile and were redone.
5. **Smaller:** a test picked the photo before the page had drawn its photo box (it now waits); a test used a plain link where the test router needs its own link.
6. **Two failures that only showed in the FULL run, never when a spec ran alone.** (a) A test measured a picture's width the instant it appeared, but the page loads pictures only as they come into view, so once in a full run the width was still 0: it now waits for the picture to load. (b) A real-backend test borrowed the "another business" login that a different spec later changes the password of; run alone it passed, in the full run the order made it fail. It now uses its own outsider account (`D_*`) that nothing changes. **Lesson: run the whole suite, in order, before trusting a spec that passed alone; and never borrow an account that another test is allowed to change.**
### Planted bugs for this step
- **23 of 23 caught.** The first round caught 14, **missed 5** (above) and had 4 that did not compile. Examples caught: photos not limited to 2000 pixels, photos not shrunk at all, the original sent instead of the shrunk copy, any file type accepted, no limit of 12, a failed photo vanishing silently, an ended session showing a message, finishing without a second press, an untrimmed note, finishing twice, a too-long note sendable, a finished visit still offering to finish, the finish link failing the scan.

## 49. The office's photos and the service report: smaller slips, and one lesson about copies
1. **A customer-facing page quietly shows the technician's words.** The server's service report prints the technician's completion note as written. Step 15's screen told the technician only "The office will read this." A technician writing "customer was rude, gate broken" would have put that on a page handed to the customer. Found by reading what the report contains while building the office screen, not by a test. Fix: the technician's screen now says "It also appears on the customer's service report, so write it for the customer", and the office's report card warns "The technician's note is shown on it exactly as written, so read it first" (or says there is none). **Lesson: when two screens meet on one piece of data, read the second screen before trusting the first one's wording.** (There is still no way for the office to edit the note before printing: noted for later.)
2. **I copied the photo area, then turned it into one.** The technician's photo area worked, and the office needed the same thing with different server addresses and one extra power (delete). Rather than copy 200 lines, the area now takes a small "source" (what to list, upload, delete, and whether adding is allowed) from each side. The technician's tests kept passing through the move, which is the proof the move was safe. Each side has a test that its photos never appear on another job.
3. **A new tab could not reach the pretend server.** My fake server was attached to one browser page, so a link opened in a new tab (the photo, the report) hit the bare development server and showed an error page. It is now attached to the whole browser; page-specific overrides still win.
4. **A delete test read too early.** While the "Delete this photo for good?" question is open, the photo itself is not drawn, so a test that counted pictures after pressing "Yes" saw one fewer a moment before the server had actually deleted it, and read the server too soon. It now waits for the question to close, which only happens after the server answers. (The same family as the entry 48 timing slips: wait for the thing that proves it finished.)
5. **A plain-text uploader name** is shown as text (tested with HTML in the name); a very long one wraps.
### Planted bugs for this step
- **17 of 17 caught** (one did not compile at first and was redone): delete without asking, deleting one clears all, a double tap deleting twice, the technician offered Delete, "already deleted" shown as an error, a photo or the report opening without safe link settings, the uploader hidden, adding to a cancelled job, a quote or a scheduled job getting a photo area or a report, a wrong report address, the wrong note warning, photos shared between jobs, the technician not told the note goes on the report, a failed delete saying nothing, the Delete button too small.

## 50. Bills: a backend gap, a security advisory with no fix, and a lookup my unit tests could not see
1. **A backend gap, found by reading before designing.** The job page must show "the bill for this job" (or offer to make it), but the invoice list could be filtered by customer and status, not by job, and nothing returned a job's bill. Reading the backend first showed it (the same habit as entry 45). Fix: a small `job_id` filter on `GET /invoices`, with tests (a job's own bill, an unknown job gives an empty list, bad ids refused, another business's job finds nothing), a live-server check, and the API spec and the frontend's types regenerated. **Two planted backend bugs caught:** the filter ignored, and the filter comparing the wrong column. Backend: 748 tests.
2. **A security advisory with no fix.** The final check ran `pip-audit` and it reported GHSA-rr9w-vmjp-9cg9 on Pillow 13.0.0 (the newest version; no fixed release exists). Read the advisory instead of reacting: it concerns `ImageMath`'s integer divide and modulo, which this app never uses (it only opens, checks and re-saves photos). So CI now ignores that one advisory on purpose, with the reason written in the workflow file, **and a test fails if `ImageMath` ever appears in the app or scripts** so the reasoning cannot quietly stop being true. I proved the test bites by planting a use. When Pillow publishes a fix: update `constraints.txt` and delete the ignore. **Lesson: an ignore needs a reason, a guard that keeps the reason true, and a note on when to remove it.**
3. **A lookup my unit tests could not see.** The job page's "find this job's bill" call is replaced by a pretend one in unit tests, so a version that forgot to say "for this job" (and returned the newest bill of any job) passed every unit test. The deliberate bug showed it; the browser tests (a job shows its OWN bill, never another job's) and the real-backend test (the job filter finds exactly that bill) are what catch it. **Lesson: whatever a test pretends, something else must check the real thing.**
4. **My fake server was written in the wrong order.** The bill endpoints used a helper that is declared further down the same function, so every bill test failed at once with "cannot access before initialization". The fix was to move the endpoints below the helper. A clue that it was one cause, not 57: every failure had the same first line.
5. **Staff cannot undo a payment, so recording one asks twice.** A design point rather than a bug: only the owner may take a payment back, so a staff member who taps the wrong button could not repair it. Recording a payment therefore asks "Record ₹3,000.00 as paid by UPI? Only the owner can undo it." first (the owner is told "You can undo it later."), and taking one back asks "Use this only if the payment was recorded by mistake."
6. **My own rule caught me again.** In the final check, the code-rules test failed on a setup hook in my new bill tests that returned a value (the mistake from entries 37 and 41). The rule I made after the last time did exactly its job; fixed in one line. This is the best argument for turning a lesson into an automatic rule.
### Planted bugs for this step
- **24 of 24 caught, and for the first time none was missed.** Two did not compile at first and were redone. They covered: a quick double tap making two bills or two payments, a payment recorded without asking, every payment recorded as cash, staff offered the undo, the undo without asking, "already paid" or "already has a bill" not catching up, the job's bill card or Home money or the bills list not refreshing after a payment, the printable bill opening in the same tab or at a wrong address, the bill looked up without the job, the Money tab not lit, misworded ways of paying, the "bill made" notice never shown or repeating on reload, a bill offered for an unfinished job, and the way-of-paying buttons too small.

## 51. The Money page: a bug I had already fixed once came back by a different road
1. **"No paid bills yet." said while still loading.** On the Jobs page (step 13) I fixed a bug where switching views keeps the old list on screen while the new one loads, and if the old list was empty the page read it as "nothing here" for the new view. On the Money page I used the same "keep the old list" idea and the same mistake came back, **by a different road**: between To collect and Paid (and when a search changes) the page reuses one list, so an empty old list showed the new view's empty sentence for a moment ("No paid bills yet.", "No bills match that search."). Found while *preparing the deliberate bugs*: one of them turned out to be a no-op, which made me ask why. Two new unit tests failed first (proving the bug), then the fix: an empty old list counts as loading. **Lesson: when a bug is fixed in one place, search for the idea that caused it, not just the line.** (Now noted for the step 19 and later lists.)
2. **A backend gap again, found by reading first.** The "To bill" list needs the finished jobs with no bill; only a count existed on Home. Added an `invoiced` yes/no filter to the jobs list (the same style as `confirmed`). A backend test ties the list to Home's number so the two cannot disagree (and checks another business's jobs never appear), a live-server check does the same, two planted backend bugs were caught (the filter ignored, and inverted), and the API spec and the frontend's types were regenerated.
3. **Another project's server was on my test port.** The browser tests insist on port 5173 (the backend trusts only that address), and this morning your other project's dev server (AIReadr's front end) was already running on it, so my run refused to start. It is not mine, so I did not stop it. Instead the tests now read an optional `E2E_PORT` (default 5173, so nothing changes normally): the app, the fake-API suite and the real-backend suite use it, and the throwaway backend is told to trust that address. The eight places that wrote `localhost:5173` by hand now share one setting. CI is unchanged. **Lesson: a test that cannot start because something else is on its port should never mean "stop the other thing".**
4. **My total of unit tests was wrong when I reported it** (I said 892; the real number was 865). Re-reading the command output instead of remembering it is the fix.
### Planted bugs for this step
- **23 of 23 caught on the first round.** They covered: Money opening on the wrong view, any view accepted from the address, the Paid view asking for unpaid bills, "to bill" listing every finished job, the search untrimmed or sent for every letter or never sent, paging at the wrong place or always offered, wrong counts or the wrong "nothing to collect" sentence, an unpaid bill labelled Paid, the Make the bill button under the card's link, a double tap making two bills, the jobs list or Home counts not refreshing after making a bill, "already has a bill" not catching up, the Home line opening the wrong view, the job filter never sent, a button too small to tap, long names running off the screen, the search box shown where there is nothing to search, and the old empty list read as "nothing here" while loading.

## 52. Technician pay: the same accessibility slip twice, and a test harness that refused to trust a broken baseline
1. **A button's spoken name hid its visible words, for the second time.** The "Change pay" button next to each job was given the spoken name "Change the pay for Customer 11". Voice-control users say what they *see* ("click Change pay"), and the accessibility rules require the visible words to be part of the spoken name (the same failure as step 15's "Finish this visit"). The browser scan caught it again. Fix: "Change pay: Customer 11". **Lesson: the rule is now written in two places (problems 48 and here); when a name must say whose button it is, put the visible words first and the person after a colon.** (The other buttons that name a person, such as "Make the bill for Customer 11", already started with their visible words.)
2. **Money that the screen adds up is only ever a safety check.** The pay page shows the exact total of the ticked jobs (whole paise, never floating point, tested with 0.10 + 0.20 = 0.30) and sends that total with the payment. The server adds the same jobs itself and refuses the payment if the two totals differ, so a screen that was out of date (a job's pay corrected on another phone) can never pay the wrong amount. Proven twice: in the browser against the pretend server (the changed amount is refused with "add up to a different amount than expected. Nothing was changed." and the screen then shows the true total), and against the real server's own API (a wrong `expected_total` gets 409 and nothing changes).
3. **A harness that refuses a broken baseline did its job.** The first deliberate-bug round reported all 26 experiments as "does not even build". The cause was a leftover unused variable in my real-backend test file after an edit (the real-backend suite runs without typechecking, so that spec still passed). The harness typechecks before judging anything, so it refused to call results on a baseline that was itself broken. Fixed, and the round re-run. **Lesson: run the typecheck after editing a test file, even when the test run is green.**
4. **Four tests of mine were slightly wrong in ways that only a real server shows:** a total measured before I corrected one job's pay (so the difference was 125.50, not 325.50), a card filter that also matched receipts (the technician's name is on both), a receipt count that included an earlier test's receipt, and a total I had mistyped in my head. Each was fixed by comparing before and after on the same snapshot.
5. **An equivalent mutant, recorded honestly.** One deliberate bug, "the job rows are too small to tap" (removing `min-h-11` from the row), was not caught. It cannot be: each row's name, date line and padding are already taller than 44 px, so the minimum height is only a safety net, not a behaviour. (Two guards for one thing; the tap-target test is real and was shown to fail for other screens.)
### Planted bugs for this step
- **25 of 26 caught, and 1 equivalent mutant** (above). Three did not compile at first and were redone. They covered: a non-number counted as a rupee, a pay above the limit accepted, the safety-check total never sent, every job paid instead of only the ticked ones, unticking not changing the total, "Tick all" unticking, paying or voiding without asking, a quick double tap paying or voiding twice, "jobs changed meanwhile" not catching up, no warning for a job with no pay set, a corrected pay sent as typed or a bad amount not caught, voiding not refreshing who is owed, a voided receipt voidable again, the printable receipt at a wrong address or in the same tab, Home's line opening the wrong page, staff offered the link or the pages open to staff, the wrong total owed, a technician owed nothing still opening, wrong paging, and a long name running off the screen.

## 53. WhatsApp reminders: the explanation disappeared with the thing it explained
1. **A message that vanished before anyone could read it.** When two people work the same reminders (the owner and a staff member), one of them can tap "I sent it" on a reminder the other already handled. The server answers "This reminder is not pending." The screen put that sentence inside the card and refreshed the list, and the refresh removed the card, so **the reason disappeared with the card** and the person saw a reminder simply vanish. Found by the browser test ("someone else already handled it: the reason is shown"), after my unit test had passed because it only checked that the list refreshed, not that the reason could still be read. Fix: the reason is shown at the top of the page, where it stays ("Customer 1: This reminder is not pending."), and the unit test now checks it. **Lesson: a message about an action must not live inside the thing the action removes.**
2. **A link checker, written before it was needed.** Each reminder comes with a WhatsApp link built by the server. Putting a link from the network into a page is the classic way to send people somewhere else, so the app checks every link first (`lib/whatsapp.ts`): `https`, the WhatsApp host and no other, a number of 8 to 15 digits as the path, and only a `text` parameter; no login in the address, no port, no fragment, no second parameter. A link that fails shows "WhatsApp cannot be opened for this reminder." and never becomes a link. 20 look-alike and attack links are tested (a host that only ends the same way, a login before the real host, a script link, a second parameter, a path trick), five deliberate bugs removing each check were caught, and the same is proved in a real browser: a hostile customer name `A & text=evil #frag <script>…` stays inside the message (the link still has exactly one `text` parameter and no fragment).
3. **The tests never contact the real WhatsApp website.** The browser tests answer any request to it with a pretend page, so they can open the new tab, read its address and check the typed message, with no internet and nothing sent.
4. **My first unit test of a count read two things at once.** "Nothing to send right now." appears both in the page header and in the empty list; the test now says which one it means. (Small, but the same slip as the earlier "two elements with the same text" failures.)
### Planted bugs for this step
- **23 of 23 caught** (two did not compile at first and were redone). They covered: any website accepted as a WhatsApp link, an unsecured link accepted, a second parameter or a login in the address accepted, a too-short number accepted, the server's link used unchecked, WhatsApp opening in the same tab, "I sent it" never made the main button, a double tap marking twice, a customer who said STOP offered the message, no Undo, no refresh after a change, "handled by someone else" not told, "To send" showing reminders not due, any ?view= accepted, an empty old list read as "nothing here" while loading, the next page starting in the wrong place, Home's line or the More page not leading here, technicians able to open it, a button too small to tap, a long name running off the screen, and a kind of reminder with the wrong words.


## 54. Reminder replies and wording: a button that pushed the page off the screen, and a "Saved." that vanished

1. **A long button made the whole phone page scroll sideways.** "Use the built-in wording for the check-in after a visit" was written on one line and was 61 pixels wider than a 390-pixel phone. The browser overflow check caught it. The fix: a short visible label ("Use the built-in wording"), the full words kept for screen readers (`aria-label` starting with the visible words), `whitespace-normal` on the button and `min-w-0` on the boxes around the text areas. Lesson: a button's text is content too, and content wraps.
2. **"Saved." disappeared the moment it appeared.** After saving, the settings reload and the form is rebuilt from the new values (so its boxes match the server). The "Saved." message lived inside the form, so it was thrown away with it. The fix: the page that owns the form keeps the message. A unit test now saves and then expects the message.
3. **Two boxes with the same name.** Every message box was first called "The message", so a test (and a screen reader user) could not tell them apart. Each box is now named after its own purpose ("Message for visit confirmation"). Distinct names are for people before they are for tests.
4. **A message over the limit was not flagged while typing.** It was only checked at Save, so a very long text looked fine. Length is now flagged as you type; the other problems wait for the first Save so a half-written message is not shouted at.
5. **A wrong expectation in the real-server test.** After "said STOP" the customer page says "This customer said STOP, so no WhatsApp messages are sent to them." and my test looked for other words. The app was right; the test was changed, after checking the page.
### Planted bugs for this step
- **26 of 26 caught** (two did not compile at first and were redone). They covered: an unknown blank accepted, a message over 600 characters or an empty message accepted, days out of range accepted (365, and 0 for the warranty), everything sent even when unchanged, a change of only spaces sent, a number of days sent as text, the built-in wording sending an empty message instead of `null`, putting the built-in wording back without asking, STOP and "confirmed" tapped twice, a double tap stopping twice, no refresh of the customer or the job after a reply, "the visit is no longer scheduled" not told, the link after a reply going to the wrong place, the link to the wording page going the wrong way, staff able to change the wording, and a Save button too small to tap.


## 55. Warranty lookup: no bug in the app this time, only slips in my own tests

1. **No defect was found in the app** by the unit, browser or real-server checks, and the 28 deliberate bugs were all caught (two did not compile at first and were redone as `(void x, ...)` forms). I am recording that plainly, because "nothing broke" is also a result.
2. **Three wrong guesses in tests, each fixed by reading what the screen really says.** I wrote the date as "Sun, 10 Jan 2031" when lists use "10 Jan 2031" (a weekday is only on the visit screens); I expected "250.5 sq ft" when the server stores "250.50" and the screen shows it exactly; and a link search for "Mehul Shah" matched three links (the name, the call link and the job link all contain the name), so it needed `exact`.
3. **A cached view is not asked again.** A test expected a new request each time a view button was pressed, but pressing "All" a second time uses what was already loaded (as designed). The test now checks that each view was asked for once and that the screen matches.
4. **A tooling slip.** I typed `npx eslint` out of habit; this project uses `oxlint` (`npm run lint`). `npx` offered to download a package that is not part of the project; nothing in the project changed. Lesson: use the project's own scripts.
### Planted bugs for this step
- **28 of 28 caught.** They covered: spaces sent with the search, a request for every keystroke, each of the three filters asking for the wrong thing, any `?view=` accepted, a very long `?q=` not cut, the search or the view missing from (or always written to) the address, a wrong state label, the days left or the end date not shown (the treated date shown instead), the job or customer link opening the wrong record, the area shown unformatted, "Show more" never offered or starting in the wrong place, an old empty list read as "nothing here" while loading, the "look in the customers" link not encoded, a clear button that does nothing, the chosen view not marked, the More page or Home's line not leading to the right place, the view buttons or the search box too small to tap, and a long name or service running off the screen.


## 56. The team: a long name pushed a page off the screen, and a form that showed its problems in rounds

1. **A long name ran off the screen on a person's page.** The name is in the heading (which wraps) but also inside a dozen sentences ("It applies to jobs given to … from now on", "Switch off …'s access?", the label of the password box). Only the heading could break a very long word, so the whole page grew sideways by 1,422 pixels. The browser overflow test found it on its first run with a 200-character name. The fix: let every word on that page break anywhere (`overflow-wrap: anywhere`) from one place, instead of patching each sentence. Same lesson as problems 15 and 23: user text can be any length, anywhere it appears.
2. **A phone number link 20 pixels tall.** On the person's page the sign-in number was an inline link inside a sentence, much smaller than a thumb. It is now its own row with the usual 44-pixel height. Found by the tap-size check.
3. **The form showed its problems in rounds.** With the name empty, the password and pay problems did not appear until the name was fixed, because the schema library skips whole-form checks while any single field is wrong. Someone would fix one thing, press the button, and meet the next. The password and pay checks now run beside the schema's and all problems show at once. A test fills nothing and expects all four messages.
4. **The fake server drifted from the real one.** My pretend server refused `password12345` as "too common"; the real server's list has `password1234`. The real-server test caught it at once (the real one accepted what the pretend one refused). The pretend server now carries a copy of the real list, with a comment saying where it came from.
5. **Test slips, each fixed after reading what the screen says:** a search by "First password" also matched the "Show first password" button (labels must be exact); a name with markup in front went over the 100-character limit, so the form correctly refused it; a link search for a name matched the name link and the call link; and my fake list did not change after "switch off", so the page correctly went back to showing the person as active.
### Planted bugs for this step
- **32 of 32 real ones caught, and 1 that is not a bug** (it removes a second check for "yourself" that the "owner" check already covers, because only an owner can open this page; it is kept on purpose). Four did not compile at first and were redone. They covered: a shorter or simpler password accepted, one with their phone number in it accepted, look-alike characters or a biased or `Math.random` suggestion, a pay over the limit, office staff asked for or sent a pay, a pay sent as typed, a phone already in use or a refused password not shown beside its box, the team or the job choosers not refreshed after adding or switching off, the password shown from the start or left on the screen after it is set, a new password or switching off without asking, a quick double tap switching off twice, a weak password not stopped on the screen, another owner offered a reset, people who were switched off vanishing from the list, staff shown the Team link or able to open the pages, a long name running off the screen, and a phone link too small to tap.


## 57. Business details: a "Saved" notice that outlived its truth, an API description that was wrong, and a rule I had to check twice

1. **The "Saved." notice must disappear when the form changes again.** First version: it stayed until the next successful save, so a person who typed a new phone number still saw "Saved." above it. It now shows only while the form matches what was saved. (The notice itself lives in the page above the form, because saving rebuilds the form from the saved copy, and a notice kept inside would vanish with it: the same lesson as problems 54, applied from the start this time.)
2. **The API's own description was wrong.** It said "Bills made from now on use the new details." In fact bills, service reports and payout receipts read the details when they are opened, so a change shows on **older** bills too. I found it by reading the code before writing the screen's wording, then proved it on a real server (an older bill, opened after a change, shows the new phone, UPI id and terms), then corrected the description and regenerated the API spec. The test that keeps the spec in step with the code passed. A wrong description is worse than none: the screen would have promised something untrue.
3. **A test slip:** I counted the characters of two sample texts by eye (28 and 43) and the screen counted 29 and 42. The screen was right.
4. **Closing gaps before the deliberate-bug round.** Three things nothing was checking were added first: a UPI id with nothing after the `@` (`shahpest@`), that the WhatsApp reminders are refreshed after a save, and that the form restarts when the saved details change underneath it (so a colleague's change is never sent back). The round then caught everything.
### Planted bugs for this step
- **25 of 25 real ones caught, and 1 that cannot be told apart from correct behaviour** (a failed save "says saved", but the notice is only shown while the form matches what was saved, so it can never show after a failed save; that guard is the point). One did not compile at first and was redone. They covered: every limit (name, address, terms) too loose, an empty name accepted, any text as a phone or UPI id, a 3-digit phone, a UPI id with nothing after the @, every detail sent or a stray space counted as a change, an emptied detail sent as empty text, the notice staying after a change or lost on rebuild, a refusal shown beside the wrong box, the reminders or their preview not refreshed, staff able to edit, the form not rebuilt when the saved details change, a control character accepted, a phone sent with spaces, a wrong character counter, a Save button too small or always available, and the More page not leading here.


## 58. Activity log and personal data: the long-name trap a third time, and four tests that could not tell a bug from a working screen

1. **A long name ran off the screen in the erase section** (the name is in the question, the list of what happens and the "downloaded" message). It is the same trap as problems 15, 23 and 56: text from a person appears inside several sentences and only the heading was allowed to break. The browser overflow test found it on its first run; the section now lets any word break anywhere. Three times is a pattern: **every new card or section that puts a person's text into a sentence needs the long-name test from the start**, and now every one of them has it.
2. **Odd text stayed in the address.** The log ignored an odd filter (it was never sent to the server) but left it in the address bar, unlike the warranty lookup. Found by the browser test; the page now rewrites the address to what is really being asked for.
3. **Four weak tests, found by the deliberate-bug round.** (a) Nothing in the unit tests looked at the address after an odd filter. (b) My "quick double tap" tests passed even with the lock removed, because the button also disables itself and a test that taps with a pause in between gives it time to; the tests now tap twice in the same instant, before the screen can redraw. (c) "The sign-in is left alone after erasing" could not see anything: an active query that is marked out of date is read again at once and the mark disappears. The test now counts reads of the sign-in instead. (d) Three planted bugs did not compile and were redone.
4. **Test slips, each fixed after reading what the screen does:** my fake log cycled through six kinds of entry, so "payment recorded" appeared twice and a strict link search matched two; the development build starts every request twice on purpose (React's double mount), so a test must compare what was asked, not how many times; and on a Mac an arrow key opens a drop-down instead of choosing, so the keyboard test types the option's name.
5. **Two older real-server tests broke because of shared leftovers, not because of the app.** The real-server tests share one throwaway business, and my new specs finished jobs for the shared technician without setting any pay, so the payouts screen correctly said "3 jobs have no pay set" where an older test expected the singular, and then still found "No pay set" on other people's jobs. The fix is in the new specs (each finished job is given its pay, so a test leaves nothing behind that another test counts) plus plain-and-plural wording in the old assertion. A second old test read "the status line" and matched two "Loading…" lines on a busy machine; it now looks for its own message. Lesson: a test that shares a database must clean up what it creates, or the next test pays for it.
6. **A guard against drifting from the backend.** The list of kinds of log entry is written by hand on the screen; a test now reads the backend source and fails if the backend writes a kind the list does not have.
### Planted bugs for this step
- **37 of 37 caught** (after the four tests above were tightened and three bugs were redone). They covered: any action text accepted from the address, a kind of entry missing from the list, impossible dates or a same-day range refused or accepted wrongly, a person that is not a number, the filters missing from the address, amounts unformatted, wrong links (bill, photo), an unknown kind of entry hidden, "1 jobs", no "Show more", an empty old list read as "nothing here", "from after to" still asking the server, odd text left in the address, Clear and Refresh doing nothing, the More page or the router letting the wrong people in, the word ERASE accepted in any case or not needed, erasing or preparing a file twice on a quick double tap, a file not named after the customer, lists not read again after erasing or the sign-in read again too, the notice lost when the page changes, the section shown to staff or for an erased customer, a download link left on the page, the in-memory copy not released, an unreadable file, the time of day missing, and long names running off the screen.


## 59. Installable and offline: a bug only a real browser could show, a guard that caught my own comment, and a limit of the test tool

1. **The saved app would not open offline, because of one word in a server header.** The service worker saved the app's files at install and looked them up when the page asked. In a real browser the offline page stayed blank. The server answered with `Vary: Origin`, and the browser's script request carries an `Origin` header that the install-time request did not, so the browser's cache lookup said "not saved" for a file that was saved. The first version of the sandbox test used a server answer without that header, so it passed. The fix is one option (`ignoreVary`) on the lookup; the sandbox test now answers with `Vary: Origin` and asks the way a script tag does, and fails without the fix (checked on its own). Lesson: a test double must carry the awkward details of the real thing (the same lesson as problems 28 to 30 and 56).
2. **The build stopped itself, correctly.** The build writes a fingerprint into the worker in place of a placeholder, and refuses to continue unless the placeholder appears exactly once. My first version of the worker mentioned the placeholder in a comment, so it appeared twice and the build failed on its first run. I reworded the comment. That is the guard doing its job: a worker with no fingerprint would never be seen as new, and nobody would notice until a customer ran an old version for months.
3. **The test tool cannot intercept the browser's own check for a new worker file.** My first update test tried to swap in a different worker file by routing the request; it never saw it. The test now changes the built file on disk (same length, a different fingerprint), only in one browser project because the file is shared, and always puts it back.
4. **Faked answers survive "offline".** Playwright's offline mode still lets faked API answers through, so a test that only switched it on proved nothing about failing requests. The fake server now has a "network down" switch that fails the request itself.
5. **A hidden default.** The data library holds requests and saves back while the browser says it is offline and sends them when the signal returns, which would have left "Loading…" on screen forever and could have sent a "Record payment" minutes after it was tapped. Both now fail at once (`networkMode: 'always'`), with tests.
6. **Test slips:** a probe string ("Satellite") for "no personal data in the cache" also appears in the app's own help text, so it matched; the probe now uses made-up names that appear nowhere in the app. A first run of the PWA tests printed hundreds of lines of the app's bundled code on a failure; reports are now read through a filter.
7. **My deliberate-bug round was meaningless the first time, and a new guard now stops that.** The harness judges by "did the tests fail", and I had broken a code rule in my own new test files (a test hook that returns a value, the rule from problems 37 and 41). With the baseline red, every bug planted in the unit-tested files looked "caught" for the wrong reason: 43 of 43, and worth nothing. A full-suite run caught the red baseline; the harness now runs every command it will use on the **unmodified** code first and refuses to start if any is red (it also caught me running two browser suites at once on the same port, which wiped one run's results folder: the four failures from that were not real, and the tests passed when run alone). The round was then run again properly, and found one real gap (a save sent as a page navigation, or aimed at a built file, was not covered); the test was strengthened.
8. **A flake in my own update test:** it asked the page a question while the page was reloading, which fails. The poll now tolerates a reload; the built-app suite passed three times in a row afterwards.
9. **The favicon was still the template's.** The purple logo that came with the project template was in use as the app's icon; it is now the green shield used in the app's header, with the PNG icons made from the same drawing.
### Planted bugs for this step
- **43 of 43 caught** on the valid run (five did not compile at first and were redone, and one test was strengthened after the round showed a gap, see 7 above). They covered: data from `/api` kept or answered, saves or other sites going through the worker, any message making a new version take over, an install that succeeds with a missing file, old versions' files kept or other caches removed, the open pages not claimed, saved files missed under `Vary: Origin`, the page fetched from the browser's cache at install, failed answers saved, the offline page saying 200, every file handled rather than only built ones, the stylesheet not found, any fingerprint accepted or a placeholder-less worker built, the first install offered as an update, the page reloading unasked, a wrong update message, registering in development or with the wrong scope, never checking or checking while hidden, a waiting version ignored at start-up, the offline bar never shown or the app always thinking it is online, "Update now" doing nothing or pressable twice, the update offer hidden while online, the install offer not held back or usable twice, the home-screen app not recognised, the install card shown when installed or the iPhone hint shown everywhere, reads or saves waiting for the signal, an icon missing from the manifest, the wrong start address, a wrong colour, no manifest link, the worker never registered, the banners missing, and the build not stamping the worker.


## 60. Polish: nothing found by the scanner, five things found by looking, and a test habit that lazy loading broke

1. **The strict accessibility scan found nothing.** Every one of 28 screens, with all of axe's rules including the stricter "best-practice" ones, at the four sizes and at 320 pixels wide, was clean on the first try. I checked that it was looking at real screens (each page printed its heading) before believing it. The work therefore had to look at what a scanner cannot see.
2. **Focus fell to the top of the page after every move between screens** (`document.activeElement` was `BODY`). The tapped link disappears with the old screen, so a screen reader said nothing about the new one and a keyboard user had to tab through the whole menu again. The app now puts focus on the new screen's heading, only when the path changes. My first version had a bug only the browser tests showed: while developing, React runs every effect twice on purpose, and my "first time" flag took the second run for a move and grabbed focus on first load, so "Skip to content" was no longer the first Tab stop. It now remembers the last path instead of a flag, with a test that runs it the way development does.
3. **Making the text twice as big pushed five screens sideways.** The shared Button forced its words onto one line ("Stop WhatsApp messages", "Suggest a password" were wider than the phone); the header's main action, the job total, the team card's badges and the calculator's price column did the same. Buttons now wrap and grow (single-line buttons look exactly as before), and the 200% test covers 18 screens.
4. **The "page not found" screen said "This screen is built in no step"**, leftover scaffolding wording. It is now a proper screen with its own title and a way home (to the visits page for a technician).
5. **There was no error boundary at all**, so a screen that failed to draw or to download was a blank white page. Splitting the app made the second case possible (no signal when a screen is first opened), so one boundary now covers both with plain words and a button, and the menu keeps working.
6. **The worker had to learn about the pieces.** Pieces are not named in the start page, so a screen not yet opened would not have opened offline. The build now writes the list into the worker and refuses a file name that is not a plain built-file name. A real-browser test opens two never-visited screens with the signal off.
7. **Lazy loading broke a habit in my tests.** Many tests make the pretend server answer after 400 to 700 ms and then watch for "Loading…". Before, that window started right after the page loaded; now it starts when the screen's code arrives, and Playwright's polling can step over a short window (one test passed once in three). The delays are now 2,000 ms. One offline test switched the signal off before the screen had downloaded, and the new boundary correctly said "could not be loaded"; the test now waits for the screen first.
8. **Harness: the machine stalled.** A planted-bug baseline went red when I ran it in the foreground without `caffeinate` (one run took 7.8 minutes and exited non-zero though both tests passed); the baseline check from problem 59 caught it and the rerun under `caffeinate` was clean.
9. **A planted bug showed one defensive class was unnecessary.** Removing the `min-w-0` from the calculator's two columns was not caught. Testing each column alone showed the price column needs it (a long service name overflows without it) and the lines column does not; the unneeded one was removed.
### Planted bugs for this step
- **31 of 31 real ones caught** (one did not compile at first and was redone; one more was code that turned out not to be needed and was removed). They covered: focus moved on first load or taken from someone typing, never given to the heading, never given to a late heading, no fall-back, the heading put in the Tab order or showing a ring, the development double-run, a broken screen trapping the person, a failed download shown as a crash, a Reload button that does nothing, nothing shown while a screen is fetched, no boundary and no focus hook in the frame, a wrong or untitled not-found screen, the sticky total shown at tablet size, read out twice, showing an old total as current, behind the bottom bar or never shown, the worker not told the pieces or accepting odd file names or ignoring the list, the libraries not in their own file, the build not passing the list on, a header action, buttons, a job total, team badges and the price column that cannot wrap or shrink.


## 61. The final pass: a checklist that was out of date, two things the policy test found, and a test that could not fail

1. **The security checklist was out of date in the safe direction.** Nineteen lines were still unticked although later steps had built them (stack traces, rate limits by address, photo handling, escaping, audit logging, request size, a strict policy...). An unticked box for something that exists is as misleading as a ticked one for something that does not. Every line was reconciled against a test or the code. Seven stay open, and each is a deployment step, a scale note, or a decision for later; the file now starts with what each mark means and what the review covered.
2. **A test that walks every endpoint.** The per-area tests list their endpoints by hand, so a forgotten one would be silently uncovered. `tests/test_every_endpoint.py` reads the API's own description and checks all 68 operations: each refuses a visitor (401), each change refuses a form on another site (403, even for a signed-in owner), and no answer can carry a password, hash, token or secret. Proving it can fail took two tries. My first planted bug (removing an endpoint's login dependency) was not a bug at all: the endpoint is also protected by its database dependency, which needs a login too (two layers). Removing a router's origin check, and adding an open endpoint, were both caught.
3. **The policy test found something I did not know about.** Opening the built app under the strict Content-Security-Policy reported one violation on every page: `eval`. The form-checking library (zod) tests whether the browser allows `new Function` so it can speed itself up, and falls back if not. It worked either way, but under a strict policy it is a violation on every page load. Zod has a switch for it. My first fix still failed: the setting has to be made before any form check is created, and the app imported the sign-in page (which creates one) first. It is now the first import of the start-up file, with a test that keeps it first. A real-browser test would have caught either mistake; a code review would have caught neither.
4. **Answers now say how they may be kept.** Every JSON answer carries `Cache-Control: no-store` (unless the endpoint sets its own: bills, photos) and a policy of `default-src 'none'`, production adds HSTS, and the server no longer announces itself. A test crashes an endpoint on purpose with a message full of SQL, a phone number and a file path, and checks none of it appears.
5. **A test that could not fail.** The check for the new Dockerfile flag searched for the text after the first `CMD`, which is the health check's, and my own comment above the real command contained the flag, so removing the real flag changed nothing. The planted-bug round caught it. It now looks at the start command only.
6. **Small slips:** I guessed the API had over 100 operations (it has 68) and the first run said so; the 200 lines of "what is left" were scattered over four files, so they are now one checklist (`docs/before-going-live.md`).
### Planted bugs for this step
- **12 of 12 caught** (one only after its test was strengthened, see 5): JSON answers not marked no-store, an endpoint's own cache policy overwritten, the strict policy put on HTML pages, HSTS in development or never, nosniff dropped, the server announcing itself, a loosened policy on JSON, zod building code at run time, the zod setting loaded after the app (twice, by unit test and in the built app under the policy), and a router losing its origin check.

---

## Patterns across all of these

1. **Tests passing is not the same as it working.** Problems 12 and 14 were invisible to the unit tests and found only by running a real server with hostile input.
2. **Break it on purpose.** Removing a safety step and watching which test fails (problems 8 and 11) proves the tests mean something.
3. **A flaky result is a clue.** Problem 14 was 1 failure in 3 runs. Chasing it found the most serious bug.
4. **Say the weakness out loud.** Problems 8 and 10 were found by explaining the design, before any damage.
5. **Backtrack early and record why.** Problems 1 and 8 changed the plan. Both cost far less now than after launch.
6. **Test structure, not text, and prove the experiment ran.** (Problem 23 is the same slip as 17 again: I still reached for a text search.) Problems 17 and 18: assert the exact fields a response may contain, and make every "break it on purpose" run print that it executed.
7. **Find hard evidence, and test the real failure.** Entries 24 and 25: the system's own sleep log explained the odd run, and freezing the real database found a hang that no unit test could.
8. **After an automated edit, check the edit happened.** Problems 9, 18, and 20 were all "no error, but nothing changed". Look for the change itself.
9. **A test double must match the real path, and an experiment must prove it ran.** Entries 28 to 30: a probe app hid a wrong status code, and a zsh quirk made a whole round of bug-planting do nothing without any error.
10. **Make rules automatic.** Problems 6, 13, 14, and 16 each ended with a test that enforces the rule.

## Short stories for interviews

- **"A hard bug":** *Problem 14.* "Our API sometimes confirmed a save before it was committed. Unit tests passed because the test client waits for cleanup. A flaky end-to-end check gave it away. I reproduced it with a live-server test that failed on 39 of 40 requests, fixed it so the commit happens before the response, and added tests that stop it returning."
- **"A time you changed your mind":** *Problem 8.* "I built login with signed tokens, then realised logout couldn't revoke a copied cookie. I checked current guidance, moved to server-side sessions with hashed tokens, removed the old dependency, and tested that a stolen cookie dies at logout."
- **"A time the requirements were wrong":** *Problem 1.* "The brief assumed recurring contracts. One conversation with the customer showed one-time jobs with warranties, so I changed the data model before writing code."
- **"How do you test security?":** *Problems 12 and 13.* "Beyond unit tests, I run a script against a real server with injection strings, NUL bytes, parallel brute-force, cross-tenant requests, and cookie replay, and I scan the code and dependencies."

## How to add an entry
Copy the shape above: **What we saw → Why → How we fixed it → What stops it coming back → Lesson.** Add a row to the index. Add a one-line summary to the table in [tech-decisions.md](tech-decisions.md) if it matters for a decision. Prefer entries that include a failed attempt or a reversal.
