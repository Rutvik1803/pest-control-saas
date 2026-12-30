// node demo-video/run.mjs <part number>     (FRAMES = the folder the pictures go to)
import { Reel, startBrowser } from './lib.mjs'

const n = process.argv[2]
const mod = await import(`./part${n}.mjs`)
const browser = await startBrowser()
const reel = new Reel(browser, `${process.env.FRAMES}/part${n}`, mod.label)
try {
  await mod.default(reel)
} finally {
  reel.finish(`part${n}`)
  await reel.close()
  await browser.close()
}
