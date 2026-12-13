import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'vitest'
import { createChromiumBridge } from '../../../examples/plugins/chromium-tabs/bridge.mjs'

test('a selected browser reference keeps its original profile and document', async () => {
  const bridge = createChromiumBridge()
  const controller = new AbortController()
  const [port, secret] = (await bridge.pairingCode()).split('.')
  const base = `http://127.0.0.1:${port}`
  const send = (path, token, body, origin) =>
    fetch(base + path, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        ...(origin ? { Origin: origin } : {})
      },
      body: JSON.stringify(body),
      signal: controller.signal
    })
  const observed = []
  const connections = [
    { label: 'Edge', documentId: '0123456789ABCDEF0123456789ABCDEF' },
    { label: 'Chrome', documentId: 'FEDCBA9876543210FEDCBA9876543210' }
  ]
  const tasks = connections.map(async ({ label, documentId }) => {
    const peer = randomUUID()
    let result
    while (!controller.signal.aborted) {
      const response = await send('/exchange', secret, { peer, label, result })
      const { request } = await response.json()
      result = undefined
      if (request?.kind === 'list') {
        result = {
          id: request.id,
          ok: true,
          value: [{ tabId: 7, url: 'https://example.test/', title: 'Same title', documentId }]
        }
      } else if (request?.kind === 'action') {
        observed.push({ label, target: request.target })
        result = { id: request.id, ok: true, value: label }
      }
    }
  })
  for (const task of tasks) {
    void task.catch(() => {})
  }
  try {
    let edge
    for (let remaining = 20; remaining > 0 && !edge; remaining--) {
      edge = (await bridge.list()).find((tab) => tab.group === 'Edge')
      if (!edge) {
        await new Promise((resolve) => setTimeout(resolve, 10))
      }
    }
    assert.ok(edge)
    const [, grant] = bridge.select(edge.id).split('.')
    const endpoint = '/orca-chromium-tabs/v1/action'
    assert.equal((await send(endpoint, secret, { operation: 'read' })).status, 403)
    assert.equal(
      (await send(endpoint, grant, { operation: 'read' }, 'https://example.test')).status,
      403
    )
    const response = await send(endpoint, grant, {
      operation: 'read',
      target: { tabId: 7, documentId: connections[1].documentId }
    })
    assert.deepEqual(await response.json(), { value: 'Edge' })
    assert.deepEqual(observed, [
      {
        label: 'Edge',
        target: {
          tabId: 7,
          documentId: '0123456789ABCDEF0123456789ABCDEF',
          url: 'https://example.test/',
          host: 'example.test'
        }
      }
    ])
  } finally {
    controller.abort()
    bridge.close()
    await Promise.allSettled(tasks)
  }
})
