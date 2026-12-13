export const CHROMIUM_TABS_PLUGIN_KEY = 'local.chromium-tabs'
export const CHROMIUM_TABS_RESOURCES_CHANNEL = 'plugins:getChromiumTabsResources'

export type ChromiumTabsResources = {
  pluginDirectory: string
  extensionDirectory: string
}
