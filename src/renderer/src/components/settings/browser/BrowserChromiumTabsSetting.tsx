import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { useTranslate } from '@/i18n/use-translate'
import {
  CHROMIUM_TABS_PLUGIN_KEY,
  type ChromiumTabsResources
} from '../../../../../shared/plugins/installation/chromium-tabs-resources'
import type { PluginHostListEntry } from '../../../../../shared/plugins/plugin-list-entry'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../../shared/execution-host/execution-host'
import { sourceInstallTrustPrompt } from '../../plugins/presentation/plugin-install-trust'
import { usePluginInstallTrust } from '../../plugins/state/use-plugin-install-trust'
import { Button } from '../../ui/button'
import { Label } from '../../ui/label'
import { reviewInstalledPlugin } from '../navigation/open-plugins-settings'
import { SearchableSetting } from '../section-layout/SearchableSetting'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import { getChromiumTabsSearchEntry } from './chromium-tabs-search'

export function BrowserChromiumTabsSetting(): React.JSX.Element | null {
  const t = useTranslate()
  const entry = getChromiumTabsSearchEntry(t)
  const confirmTrust = usePluginInstallTrust()
  const [resources, setResources] = useState<ChromiumTabsResources | null>(null)
  const [plugin, setPlugin] = useState<PluginHostListEntry | null>()
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const api = window.api.plugins
    if (!api.getChromiumTabsResources) {
      return
    }
    let active = true
    let listRequest: Promise<PluginHostListEntry[]> | null = null
    const refresh = () => {
      const current = api.list()
      listRequest = current
      void current
        .then((plugins) => {
          if (active && current === listRequest) {
            setPlugin(
              plugins.find(({ pluginKey }) => pluginKey === CHROMIUM_TABS_PLUGIN_KEY) ?? null
            )
          }
        })
        .catch(() => undefined)
    }
    refresh()
    void api
      .getChromiumTabsResources()
      .then((result) => {
        if (active) {
          setResources(result)
        }
      })
      .catch(() => undefined)
    const unsubscribe = api.onChanged(refresh)
    return () => {
      active = false
      unsubscribe()
    }
  }, [])

  if (!resources || plugin === undefined) {
    return null
  }

  const enabled = plugin?.status === 'idle' || plugin?.status === 'running'
  const install = () => {
    const source = { kind: 'local-path', path: resources.pluginDirectory } as const
    setBusy(true)
    void confirmTrust(sourceInstallTrustPrompt(source))
      .then(async (confirmed) => {
        if (!confirmed) {
          return
        }
        const result = await window.api.plugins.install(source)
        if (!result.ok) {
          toast.error(result.error)
          return
        }
        reviewInstalledPlugin(result.pluginKey)
      })
      .catch((error: unknown) => {
        toast.error(
          error instanceof Error
            ? error.message
            : t(
                'components.settings.chromiumTabs.installFailed',
                'Could not install Chromium Tabs.'
              )
        )
      })
      .finally(() => setBusy(false))
  }
  const openExtensionFolder = async () => {
    const result = await window.api.shell
      .openInFileManager(resources.extensionDirectory, LOCAL_EXECUTION_HOST_ID)
      .catch(() => null)
    if (!result?.ok) {
      toast.error(
        t('components.settings.chromiumTabs.folderFailed', 'Could not open the extension folder.')
      )
    }
  }

  return (
    <SettingsGroup title={entry.title} id={entry.targetSectionId}>
      <SearchableSetting
        {...entry}
        className="flex flex-wrap items-center justify-between gap-3 py-3"
      >
        <div className="min-w-0 flex-1 space-y-0.5">
          <Label>{t('components.settings.chromiumTabs.name', 'Chromium Tabs')}</Label>
          <p className="text-settings-detail text-muted-foreground">
            {enabled
              ? t(
                  'components.settings.chromiumTabs.setup',
                  'Load the unpacked extension in Edge or Chrome, then pair it from the Chromium Tabs panel.'
                )
              : entry.description}
          </p>
        </div>
        {enabled ? (
          <Button size="sm" variant="outline" onClick={() => void openExtensionFolder()}>
            {t('components.settings.chromiumTabs.openFolder', 'Open extension folder')}
          </Button>
        ) : plugin ? (
          <Button
            size="sm"
            variant="outline"
            onClick={() => reviewInstalledPlugin(plugin.pluginKey)}
          >
            {t('components.settings.chromiumTabs.review', 'Review plugin')}
          </Button>
        ) : (
          <Button size="sm" disabled={busy} onClick={install}>
            {t('components.settings.chromiumTabs.install', 'Install')}
          </Button>
        )}
      </SearchableSetting>
    </SettingsGroup>
  )
}
