import { existsSync } from 'node:fs'
import { chromium } from 'playwright-core'

export async function launchBrowser() {
  const candidates = [
    process.env.DOCS_BROWSER,chromium.executablePath(),
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/chromium','/usr/bin/chromium-browser','/usr/bin/google-chrome',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  ]
  const executablePath = candidates.find(file=>file && existsSync(file))
  if (!executablePath) throw new Error('Set DOCS_BROWSER to a Chrome, Chromium, or Edge executable.')
  return chromium.launch({executablePath,headless:true})
}
