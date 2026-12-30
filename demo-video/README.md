# Demo videos

Scripts that record a silent, captioned walkthrough of the app (6 parts, about 21 minutes) from the real app, using made-up data only.
The videos themselves are not kept in git (about 250 MB).

How it works: Playwright drives the real app on a phone-sized screen against a local backend and a built preview, takes a picture at
each step, `lib.mjs` lays each picture on a 1080x1920 frame with a caption and a gold ring on what is being tapped, and
`encode.swift` turns the frames into an H.264 MP4.

## Record again

1. Start the local database, the backend (port 8000, with `CORS_ORIGINS='["http://localhost:4173"]'` and raised rate limits)
   and the built frontend (`npm run build`, then `npm run preview`, port 4173).
2. `./demo-video/reset.sh` removes the demo business (local database only) and makes a fresh one. Always reset before recording part 1,
   then record the parts in order: each part continues from the data the one before it left.
3. For each part n from 1 to 6: `FRAMES=<folder> PHOTO=<a jpg> node demo-video/run.mjs n`
4. `swiftc -O demo-video/encode.swift -o encode`, then `./encode <folder>/partN/partN.json out.mp4`
5. `python3 demo-video/sheet.py <folder>/partN 1 30 sheet.png` makes a contact sheet to check the frames by eye.

All demo logins use one made-up password (in `lib.mjs`). `seed_demo.py` refuses to run against anything but a local database.
