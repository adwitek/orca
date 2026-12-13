import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { createServer } from 'node:http'

const LOOPBACK = '127.0.0.1'
const TOKEN = /^[a-f0-9]{48}$/
const ID = /^[a-f0-9-]{36}$/
const DOCUMENT_ID = /^(?:[a-f0-9]{32}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i
const secret = () => randomBytes(24).toString('hex')
const wait = (ms, task) => setTimeout(task, ms).unref()

async function readJson(request) {
  let bytes = 0
  const chunks = []
  for await (const chunk of request) {
    bytes += chunk.length
    if (bytes > 1_048_576) {
      throw new Error('Request is too large')
    }
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

function reply(response, status, value) {
  if (!response.destroyed) {
    response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
    response.end(JSON.stringify(value))
  }
}

function pageTarget(value) {
  if (
    !value ||
    !Number.isInteger(value.tabId) ||
    value.tabId < 0 ||
    typeof value.documentId !== 'string' ||
    !DOCUMENT_ID.test(value.documentId) ||
    typeof value.url !== 'string' ||
    value.url.length > 8192
  ) {
    return null
  }
  try {
    const url = new URL(value.url)
    return url.protocol === 'https:' || url.protocol === 'http:'
      ? { tabId: value.tabId, documentId: value.documentId, url: value.url, host: url.host }
      : null
  } catch {
    return null
  }
}

function actionOf(body) {
  if (body?.operation === 'read') {
    return { operation: 'read' }
  }
  if (
    (body?.operation === 'click' || body?.operation === 'fill') &&
    typeof body.selector === 'string' &&
    body.selector.length > 0 &&
    body.selector.length <= 2048 &&
    (body.operation === 'click' || (typeof body.value === 'string' && body.value.length <= 8192))
  ) {
    return { operation: body.operation, selector: body.selector, value: body.value }
  }
  return null
}

class BrowserConnection {
  requests = new Map()
  queue = []
  updatedAt = Date.now()
  waiting = null

  constructor(label) {
    this.label = label
  }

  ask(payload) {
    if (this.requests.size >= 16) {
      return Promise.reject(new Error('Browser is busy'))
    }
    const id = randomUUID()
    return new Promise((resolve, reject) => {
      const finish = (result) => {
        clearTimeout(timeout)
        this.requests.delete(id)
        this.queue = this.queue.filter((request) => request.id !== id)
        if (result?.ok === true) {
          resolve(result.value)
        } else {
          reject(new Error(result?.error || 'Browser did not respond'))
        }
      }
      const timeout = wait(6000, () => finish(null))
      this.requests.set(id, finish)
      this.queue.push({ ...payload, id })
      this.flush()
    })
  }

  exchange(response, result) {
    this.updatedAt = Date.now()
    this.requests.get(result?.id)?.(result)
    this.waiting?.send(null)
    const send = (request) => {
      clearTimeout(timeout)
      if (this.waiting?.send === send) {
        this.waiting = null
      }
      reply(response, 200, { request })
    }
    const timeout = wait(12_000, () => send(null))
    this.waiting = { response, send }
    response.on('close', () => {
      if (this.waiting?.response === response) {
        clearTimeout(timeout)
        this.waiting = null
      }
    })
    this.flush()
  }

  flush() {
    if (this.waiting && this.queue.length > 0) {
      this.waiting.send(this.queue.shift())
    }
  }
}

export function createChromiumBridge() {
  const pairingSecret = secret()
  const browsers = new Map()
  const candidates = new Map()
  const grants = new Map()
  let port

  function prune() {
    const now = Date.now()
    for (const [id, browser] of browsers) {
      if (now - browser.updatedAt > 20_000) {
        browsers.delete(id)
      }
    }
    for (const entries of [candidates, grants]) {
      for (const [id, item] of entries) {
        if (item.expires < now || !browsers.has(item.peer)) {
          entries.delete(id)
        }
      }
    }
  }

  async function handle(request, response) {
    if (request.headers.host !== `${LOOPBACK}:${port}` || request.method !== 'POST') {
      return reply(response, 404, { error: 'Not found' })
    }
    const auth = request.headers.authorization ?? ''
    if (request.url === '/orca-chromium-tabs/v1/pair' && auth === `Bearer ${pairingSecret}`) {
      return reply(response, 200, { ok: true })
    }
    if (request.url === '/exchange' && auth === `Bearer ${pairingSecret}`) {
      const { peer, label, result } = await readJson(request)
      if (typeof peer !== 'string' || !ID.test(peer)) {
        return reply(response, 400, { error: 'Invalid browser profile' })
      }
      prune()
      let browser = browsers.get(peer)
      if (!browser) {
        if (browsers.size >= 16 || typeof label !== 'string' || !label.trim()) {
          return reply(response, 400, { error: 'Invalid browser profile' })
        }
        browser = new BrowserConnection(label.trim().slice(0, 60))
        browsers.set(peer, browser)
      }
      browser.exchange(response, result)
      return
    }

    if (
      request.url === '/orca-chromium-tabs/v1/action' &&
      !request.headers.origin &&
      auth.startsWith('Bearer ')
    ) {
      const token = auth.slice(7)
      prune()
      const grant = TOKEN.test(token) && grants.get(token)
      const browser = grant && browsers.get(grant.peer)
      if (!browser) {
        return reply(response, 403, { error: 'Select the tab again in Orca to renew access' })
      }
      const action = actionOf(await readJson(request))
      if (!action) {
        return reply(response, 400, { error: 'Invalid browser action' })
      }
      try {
        const value = await browser.ask({ kind: 'action', target: grant.target, action })
        reply(response, 200, { value })
      } catch (error) {
        reply(response, 409, { error: error.message })
      }
      return
    }

    reply(response, 403, { error: 'Access denied' })
  }

  const server = createServer({ requestTimeout: 15_000 }, (request, response) => {
    void handle(request, response).catch(() => reply(response, 400, { error: 'Invalid request' }))
  })
  const ready = new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, LOOPBACK, () => {
      port = server.address().port
      resolve()
    })
  })

  return {
    async pairingCode() {
      await ready
      return `${port}.${pairingSecret}`
    },
    async list() {
      await ready
      prune()
      const profiles = await Promise.all(
        Array.from(browsers, async ([peer, browser]) => {
          const tabs = await browser.ask({ kind: 'list' }).catch(() => null)
          if (!Array.isArray(tabs)) {
            return []
          }
          return tabs.slice(0, 300).flatMap((tab) => {
            const target = pageTarget(tab)
            if (!target || typeof tab.title !== 'string') {
              return []
            }
            const id = createHash('sha256')
              .update(JSON.stringify([peer, target]))
              .digest('hex')
            candidates.set(id, { peer, target, expires: Date.now() + 5 * 60_000 })
            return [
              {
                id,
                title: tab.title.trim().slice(0, 180) || target.host,
                detail: target.host,
                group: browser.label
              }
            ]
          })
        })
      )
      while (candidates.size > 5000) {
        candidates.delete(candidates.keys().next().value)
      }
      return profiles.flat()
    },
    select(id) {
      prune()
      const candidate = candidates.get(id)
      if (!candidate) {
        throw new Error('This browser tab is no longer available. Open the picker again.')
      }
      if (grants.size >= 1024) {
        grants.delete(grants.keys().next().value)
      }
      const grant = secret()
      grants.set(grant, { ...candidate, expires: Date.now() + 30 * 60_000 })
      return `${port}.${grant}`
    },
    close() {
      server.closeAllConnections()
      server.close()
    }
  }
}
