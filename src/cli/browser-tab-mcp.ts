import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import {
  ErrorCode,
  LATEST_PROTOCOL_VERSION,
  SUPPORTED_PROTOCOL_VERSIONS,
  type JSONRPCMessage
} from '@modelcontextprotocol/sdk/types.js'
import { waitForShutdown } from '../main/mcp-servers/agent-files/mcp-http-bridge-protocol'

const REFERENCE = /^(\d{1,5})\.([a-f0-9]{48})$/

const browserTabTool = {
  name: 'browser_tab',
  description:
    'Read visible text and control selectors, click one CSS selector, or fill one text field on an explicitly mentioned Chromium tab. Use only a reference supplied in the current request.',
  inputSchema: {
    type: 'object',
    properties: {
      reference: { type: 'string' },
      operation: { type: 'string', enum: ['read', 'click', 'fill'] },
      selector: { type: 'string', description: 'Unique CSS selector for click or fill' },
      value: { type: 'string', description: 'Text to enter for fill' }
    },
    required: ['reference', 'operation']
  }
} as const

function isToolArguments(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export async function callMentionedBrowserTab(input: unknown): Promise<unknown> {
  const args = isToolArguments(input) ? input : {}
  const match = typeof args.reference === 'string' ? REFERENCE.exec(args.reference) : null
  const port = match ? Number(match[1]) : 0
  if (!match || port < 1 || port > 65535) {
    throw new Error('Use a browser tab reference from the Orca @ menu.')
  }
  const { operation, selector, value } = args
  if (
    operation !== 'read' &&
    ((operation !== 'click' && operation !== 'fill') ||
      typeof selector !== 'string' ||
      selector.length === 0 ||
      selector.length > 2048 ||
      (operation === 'fill' && (typeof value !== 'string' || value.length > 8192)))
  ) {
    throw new Error('Choose read, click with a selector, or fill with a selector and value.')
  }
  const response = await fetch(`http://127.0.0.1:${port}/orca-chromium-tabs/v1/action`, {
    method: 'POST',
    redirect: 'error',
    headers: {
      Authorization: `Bearer ${match[2]}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ operation, selector, value }),
    signal: AbortSignal.timeout(8000)
  }).catch(() => {
    throw new Error('The local Chromium Tabs plugin is unavailable. Select the tab again in Orca.')
  })
  const result = await response.json()
  if (!response.ok) {
    throw new Error(typeof result.error === 'string' ? result.error : 'Browser action failed.')
  }
  return result.value
}

async function answer(message: JSONRPCMessage): Promise<JSONRPCMessage | null> {
  if (!('method' in message) || !('id' in message)) {
    return null
  }
  const { id } = message
  if (message.method === 'initialize') {
    const requested = message.params?.protocolVersion
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion:
          typeof requested === 'string' && SUPPORTED_PROTOCOL_VERSIONS.includes(requested)
            ? requested
            : LATEST_PROTOCOL_VERSION,
        capabilities: { tools: {} },
        serverInfo: { name: 'chromium-tabs', version: '0.1.0' }
      }
    }
  }
  if (message.method === 'ping' || message.method === 'tools/list') {
    return {
      jsonrpc: '2.0',
      id,
      result: message.method === 'ping' ? {} : { tools: [browserTabTool] }
    }
  }
  if (message.method !== 'tools/call' || message.params?.name !== browserTabTool.name) {
    return {
      jsonrpc: '2.0',
      id,
      error: { code: ErrorCode.MethodNotFound, message: 'Method not found' }
    }
  }
  try {
    const result = await callMentionedBrowserTab(message.params.arguments)
    return {
      jsonrpc: '2.0',
      id,
      result: { content: [{ type: 'text', text: JSON.stringify(result ?? null) }] }
    }
  } catch (error) {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        isError: true,
        content: [
          { type: 'text', text: error instanceof Error ? error.message : 'Browser action failed.' }
        ]
      }
    }
  }
}

export async function runBrowserTabMcp(): Promise<void> {
  const transport = new StdioServerTransport()
  transport.onmessage = (message) => {
    void answer(message)
      .then((response) => response && transport.send(response))
      .catch(() => {})
  }
  const ended = waitForShutdown()
  await transport.start()
  await ended
  await transport.close()
}
