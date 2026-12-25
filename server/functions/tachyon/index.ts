// The only door to Tachyon's part of the database. The app knows this address and no key, and this passes on exactly two
// calls. Everything in a report is checked in the database (server/schema.sql), which refuses what is not a plain report.
declare const Deno: { env: { get(name: string): string | undefined }; serve(handler: (req: Request) => Promise<Response>): void }

const CALLS = new Map([
  ['submit_report', { fn: 'tachyon_submit_report', arg: 'report' }],
  ['typical_times', { fn: 'tachyon_typical_times', arg: 'disk' }]
])
const MOST_BYTES = 50_000

const answer = (status: number, body: unknown = null): Response => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

Deno.serve(async (req) => {
  const call = CALLS.get(new URL(req.url).pathname.split('/').pop() ?? '')
  if (!call) return answer(404)
  if (req.method !== 'POST') return answer(405)
  if (Number(req.headers.get('content-length') ?? 0) > MOST_BYTES) return answer(400)
  let value: unknown
  try {
    const text = await req.text()
    if (text.length > MOST_BYTES) return answer(400)
    value = JSON.parse(text)?.[call.arg]
  } catch {
    return answer(400)
  }
  if (value === undefined || value === null || (call.arg === 'disk' && typeof value !== 'string')) return answer(400)
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
  try {
    const r = await fetch(`${Deno.env.get('SUPABASE_URL')}/rest/v1/rpc/${call.fn}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: key, Authorization: `Bearer ${key}` },
      body: JSON.stringify({ [call.arg]: value })
    })
    if (r.ok) return answer(200, await r.json().catch(() => null))
    // 400: refused for good. 429 and 503: later. Anything else is a fault here, so the app keeps its report and tries again.
    return answer([400, 429].includes(r.status) ? r.status : 503)
  } catch {
    return answer(503)
  }
})
