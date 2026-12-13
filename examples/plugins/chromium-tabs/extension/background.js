let active = null

function isPageUrl(url) {
  return typeof url === 'string' && /^https?:\/\//i.test(url)
}

async function listTabs() {
  const tabs = await chrome.tabs.query({})
  const pages = await Promise.all(
    tabs
      .filter((tab) => !tab.incognito && isPageUrl(tab.url))
      .map(async (tab) => {
        const frame = await chrome.webNavigation
          .getFrame({ tabId: tab.id, frameId: 0 })
          .catch(() => null)
        if (!frame?.documentId || frame.url !== tab.url || frame.documentLifecycle !== 'active') {
          return null
        }
        return {
          tabId: tab.id,
          documentId: frame.documentId,
          url: frame.url,
          title: (tab.title ?? '').slice(0, 180)
        }
      })
  )
  return pages.filter(Boolean).slice(0, 300)
}

function actOnPage(url, action) {
  if (location.href !== url) {
    return { error: 'The selected tab navigated. Select it again in Orca.' }
  }
  if (action.operation === 'read') {
    const selectorFor = (element) => {
      const segments = []
      for (let node = element; node && node !== document.body; node = node.parentElement) {
        const selector = node.id ? `#${CSS.escape(node.id)}` : ''
        if (selector && document.querySelectorAll(selector).length === 1) {
          return [selector, ...segments].join(' > ')
        }
        let position = 1
        for (
          let sibling = node.previousElementSibling;
          sibling;
          sibling = sibling.previousElementSibling
        ) {
          if (sibling.localName === node.localName) {
            position += 1
          }
        }
        segments.unshift(`${CSS.escape(node.localName)}:nth-of-type(${position})`)
      }
      return ['body', ...segments].join(' > ')
    }
    const controls = []
    const interactive = document.querySelectorAll(
      'a[href], button, [role="button"], textarea, input:not([type="hidden"]):not([type="password"])'
    )
    for (const element of interactive) {
      if (
        !(element instanceof HTMLElement) ||
        !document.body?.contains(element) ||
        !element.checkVisibility() ||
        element.matches(':disabled')
      ) {
        continue
      }
      const label =
        element.getAttribute('aria-label') ||
        element.innerText ||
        element.labels?.[0]?.innerText ||
        element.getAttribute('placeholder') ||
        element.getAttribute('name') ||
        element.localName
      controls.push({ label: label.trim().slice(0, 160), selector: selectorFor(element) })
      if (controls.length >= 100) {
        break
      }
    }
    return {
      title: document.title.slice(0, 512),
      text: (document.body?.innerText ?? '').slice(0, 24_000),
      controls
    }
  }
  const matches = document.querySelectorAll(action.selector)
  if (matches.length !== 1 || !(matches[0] instanceof HTMLElement)) {
    return { error: 'The selector must match exactly one element.' }
  }
  const element = matches[0]
  if (
    !element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) ||
    element.matches(':disabled')
  ) {
    return { error: 'The selected element is hidden or disabled.' }
  }
  if (action.operation === 'click') {
    element.click()
    return { clicked: true }
  }
  const isInput =
    element instanceof HTMLInputElement && /^(text|search|email|url|tel|number)$/.test(element.type)
  if ((!isInput && !(element instanceof HTMLTextAreaElement)) || element.readOnly) {
    return { error: 'Select an editable text field.' }
  }
  const prototype = isInput ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype
  Object.getOwnPropertyDescriptor(prototype, 'value').set.call(element, action.value)
  element.dispatchEvent(new Event('input', { bubbles: true }))
  element.dispatchEvent(new Event('change', { bubbles: true }))
  return { filled: true }
}

async function browserRequest(request) {
  if (request.kind === 'list') {
    return listTabs()
  }
  const { target, action } = request
  if (request.kind !== 'action' || !isPageUrl(target?.url)) {
    throw new Error('Unsupported request.')
  }
  const [execution] = await chrome.scripting
    .executeScript({
      target: { tabId: target.tabId, documentIds: [target.documentId] },
      func: actOnPage,
      args: [target.url, action]
    })
    .catch(() => {
      throw new Error(
        'The selected page was closed, changed, or is unavailable. Select it again in Orca.'
      )
    })
  if (!execution) {
    throw new Error('The selected page is unavailable.')
  }
  if (execution.result?.error) {
    throw new Error(execution.result.error)
  }
  return execution.result
}

async function connect() {
  active?.abort()
  const run = new AbortController()
  active = run
  try {
    await exchange(run)
  } finally {
    run.abort()
  }
}

async function exchange(run) {
  const { pairing } = await chrome.storage.local.get('pairing')
  if (!pairing || run.signal.aborted) {
    return
  }
  const peer = crypto.randomUUID()
  const endpoint = `http://127.0.0.1:${pairing.port}/exchange`
  let result
  while (!run.signal.aborted) {
    try {
      // Refresh the MV3 worker's idle timer while the HTTP request is waiting for work.
      await chrome.storage.session.get('pairingHeartbeat')
      const response = await fetch(endpoint, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.any([run.signal, AbortSignal.timeout(16_000)]),
        headers: {
          Authorization: `Bearer ${pairing.secret}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ peer, label: pairing.label, result })
      })
      if (response.status === 403 || response.status === 400) {
        return
      }
      if (!response.ok) {
        throw new Error('Orca is not available.')
      }
      const { request } = await response.json()
      result = undefined
      if (request && !run.signal.aborted) {
        try {
          result = { id: request.id, ok: true, value: await browserRequest(request) }
        } catch (error) {
          result = { id: request.id, ok: false, error: error.message }
        }
      }
    } catch {
      return
    }
  }
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.pairing) {
    void connect()
  }
})
chrome.alarms.onAlarm.addListener(({ name }) => {
  if (name === 'orca-reconnect' && (!active || active.signal.aborted)) {
    void connect()
  }
})

void chrome.alarms.create('orca-reconnect', { periodInMinutes: 0.5 })
void connect()
