import { Command } from "./baseCommand";
import { Stream } from "../util/stream";
import { Ascii } from "../util/ascii";
import { writeText } from "./io";

// The same queue as con.rs/hi's "Introduce yourself" (vergil-waitlist /v1/intro); page "/" marks it as from the console.
const local = typeof location !== "undefined" && /^(localhost|127\.0\.0\.1)$/.test(location.hostname)
export const INTRO_URL = local ? "http://localhost:8787/v1/intro" : "https://invite.matt-d11.workers.dev/v1/intro"
const SITEKEY = local ? "1x00000000000000000000AA" : "0x4AAAAAAFsNDUfHOF7eumR1"
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const TEXT_MAX = 1000

const ERRORS: {[code: string]: string} = {
  bad_email: "That email doesn't look right.",
  rate_limited: "That's a lot of messages from here. Try again in an hour.",
  turnstile_failed: "Couldn't check you're a person. Try again.",
}

class Cancelled {}

/** One typed line, echoed as you type; null on ctrl-D. */
export async function readLine(stdin: Stream<number>, stdout: Stream<number>): Promise<string | null> {
  let line: number[] = []
  let done: string | null = null

  await stdin.consume((chunk) => {
    for(const c of chunk) {
      if(c === Ascii.Codes.EndOfTransmission) { done = null; line = []; throw new Cancelled() }
      if(c === Ascii.Codes.NewLine) { done = Ascii.characterCodesToString(line); return false }
      if(c === Ascii.Codes.Backspace) {
        if(line.length) { line.pop(); stdout.write(Ascii.Codes.Backspace) }
      } else if(c >= 32 && c < 127 || c > 159) {
        line.push(c)
        stdout.write(c)
      }
    }
    return true
  }).catch((e) => { if(!(e instanceof Cancelled)) throw e })

  stdout.write(Ascii.Codes.NewLine)
  return done
}

let tsToken = ""
let tsStarted = false
function startTurnstile() {
  if(tsStarted || typeof document === "undefined") return
  tsStarted = true
  const w = window as any
  w.onMashTurnstile = () => {
    try {
      const box = document.createElement("div")
      box.id = "mashTs"
      document.body.appendChild(box)
      w.turnstile.render("#mashTs", {
        sitekey: SITEKEY, theme: "dark", appearance: "interaction-only",
        callback: (t: string) => { tsToken = t },
        "expired-callback": () => { tsToken = "" },
        "error-callback": () => { tsToken = "" },
      })
    } catch(e) { /* the server still decides */ }
  }
  const s = document.createElement("script")
  s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=onMashTurnstile"
  s.async = true
  document.head.appendChild(s)
}
async function token(): Promise<string> {
  for(let n = 0; tsStarted && !tsToken && n < 40; n++) await new Promise((r) => setTimeout(r, 250))
  const t = tsToken
  tsToken = ""
  try { const w = window as any; if(w.turnstile) w.turnstile.reset("#mashTs") } catch(e) {}
  return t
}

export class Message extends Command {
  command: string = "message"
  helpText: string = "leave Matt a message, with your email so he can write back"

  async run(stdin: Stream<number>, stdout: Stream<number>, _?: string[]): Promise<number> {
    startTurnstile()
    writeText(stdout, "Leave Matt a message. Type as many lines as you like; an empty line finishes. ctrl-D cancels.\n")

    const lines: string[] = []
    while(true) {
      writeText(stdout, "> ")
      const line = await readLine(stdin, stdout)
      if(line === null) { writeText(stdout, "Cancelled."); return 1 }
      if(line.trim() === "") { if(lines.length) break; continue }
      lines.push(line)
    }
    const text = lines.join("\n")
    if(text.length > TEXT_MAX) { writeText(stdout, `That's ${text.length} characters; the limit is ${TEXT_MAX}. Try a shorter one.`); return 1 }

    let email: string | null = ""
    while(true) {
      writeText(stdout, "Your email, so he can write back: ")
      email = await readLine(stdin, stdout)
      if(email === null) { writeText(stdout, "Cancelled."); return 1 }
      email = email.trim()
      if(EMAIL.test(email)) break
      writeText(stdout, ERRORS.bad_email + "\n")
    }
    writeText(stdout, "Your name (optional): ")
    const name = await readLine(stdin, stdout)
    if(name === null) { writeText(stdout, "Cancelled."); return 1 }

    writeText(stdout, "Sending...")
    try {
      const res = await fetch(INTRO_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, card: name.trim() ? { email, name: name.trim() } : { email }, page: "/", turnstileToken: await token() }),
      })
      const out = await res.json().catch(() => ({}))
      if(!out || out.ok !== true) throw new Error(out && out.error || "failed")
    } catch(e: any) {
      writeText(stdout, "\n" + (ERRORS[e && e.message] || "That didn't go through. Try again, or email matt@con.rs."))
      return 1
    }
    writeText(stdout, " sent. Thanks! Matt will write back to " + email + ".")
    return 0
  }
}
