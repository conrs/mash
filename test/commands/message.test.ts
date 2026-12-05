import { Stream } from "../../src/util/stream"
import { Message } from "../../src/commands/message"
import { Ascii } from "../../src/util/ascii"
import { Either } from "../../src/util/either"

const type = (stdin: Stream<number>, s: string) => stdin.write(Ascii.stringToCharacterCodes(s))
const tick = () => new Promise((r) => setTimeout(r, 5))
async function drain(stdout: Stream<number>) {
  await tick()
  const e = stdout.read()
  return Either.isRight(e) ? Ascii.characterCodesToString(Either.getValue(e)) : ""
}

describe("message", () => {
  let sent: any[] = []
  beforeEach(() => {
    sent = []
    ;(globalThis as any).fetch = async (url: string, init: any) => { sent.push({ url, body: JSON.parse(init.body) }); return { json: async () => ({ ok: true }) } }
  })

  it("sends the lines, the email and the name, marked as from the console", async () => {
    const stdin = new Stream<number>(), stdout = new Stream<number>()
    const done = new Message().run(stdin, stdout)
    for(const line of ["Hi Matt,\n", "love the terminal\n", "\n", "not-an-email\n", "paul@example.com\n", "Paul\n"]) { type(stdin, line); await tick() }
    expect(await done).toBe(0)
    expect(sent).toHaveLength(1)
    expect(sent[0].body).toMatchObject({ text: "Hi Matt,\nlove the terminal", card: { email: "paul@example.com", name: "Paul" }, page: "/" })
    expect(await drain(stdout)).toContain("sent")
  })

  it("ctrl-D cancels without sending", async () => {
    const stdin = new Stream<number>(), stdout = new Stream<number>()
    const done = new Message().run(stdin, stdout)
    type(stdin, "half a thought"); await tick()
    stdin.write(Ascii.Codes.EndOfTransmission)
    expect(await done).toBe(1)
    expect(sent).toHaveLength(0)
  })
})
