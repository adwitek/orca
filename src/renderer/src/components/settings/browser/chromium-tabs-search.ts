import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'

export function getChromiumTabsSearchEntry(t: Translate = translate) {
  return {
    title: t('components.settings.chromiumTabs.title', 'Browser integration'),
    description: t(
      'components.settings.chromiumTabs.description',
      'Mention tabs from your connected Edge and Chrome profiles in local chats.'
    ),
    keywords: t(
      'components.settings.chromiumTabs.keywords',
      'Chromium Tabs, Edge, Chrome, extension, pair, plugin'
    )
      .split(',')
      .map((keyword) => keyword.trim()),
    targetSectionId: 'browser-chromium-tabs'
  }
}
