import { createChromiumBridge } from './bridge.mjs'

export default function activate(orca) {
  let bridge
  const getBridge = () => (bridge ??= createChromiumBridge())

  orca.panels.handle('pairing.code', () => getBridge().pairingCode())
  orca.commands.register('chromium-tabs.mentions', async (args) => {
    if (args?.operation === 'list') {
      return bridge?.list() ?? []
    }
    if (args?.operation === 'select' && typeof args.id === 'string') {
      const reference = bridge?.select(args.id)
      if (!reference) {
        throw new Error('Connect a Chromium browser before selecting a tab.')
      }
      return `[@Browser tab] Use the browser_tab MCP tool on the selected page with reference ${
        reference
      }.`
    }
    return 'Type @ in a local Orca chat to choose a connected browser tab.'
  })
}
