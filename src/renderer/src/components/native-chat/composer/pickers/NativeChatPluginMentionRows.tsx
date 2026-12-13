import { useTranslate } from '@/i18n/use-translate'
import { PickerGroupHeading } from '../../NativeChatPickerGroupHeading'
import { PickerOptionButton } from './NativeChatPickerParts'
import type { PluginMention } from './use-plugin-mentions'

export function NativeChatPluginMentionRows({
  rows,
  start,
  selectedIndex,
  listboxId,
  activeItemRef,
  onChoose,
  onHover
}: {
  rows: readonly PluginMention[]
  start: number
  selectedIndex: number
  listboxId: string
  activeItemRef: React.RefObject<HTMLButtonElement | null>
  onChoose: (key: string) => void
  onHover?: (index: number) => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <>
      {rows.map((row, offset) => {
        const index = start + offset
        return (
          <div key={row.key} role="presentation">
            {offset === 0 || rows[offset - 1].group !== row.group ? (
              <PickerGroupHeading
                label={
                  row.group || t('components.native-chat.composer.pluginMentions', 'Plugin results')
                }
              />
            ) : null}
            <PickerOptionButton
              id={`${listboxId}-option-${index}`}
              selected={index === selectedIndex}
              activeItemRef={activeItemRef}
              onChoose={() => onChoose(row.key)}
              onHover={onHover ? () => onHover(index) : undefined}
            >
              <span className="min-w-0 flex-1 truncate">{row.title}</span>
              <span className="sr-only">{row.group}</span>
              <span className="max-w-[50%] truncate text-muted-foreground">{row.detail}</span>
            </PickerOptionButton>
          </div>
        )
      })}
      <div aria-live="polite" className="sr-only">
        {t('components.native-chat.composer.pluginResultsCount', '{{count}} plugin results', {
          count: rows.length,
          defaultValue_one: '{{count}} plugin result'
        })}
      </div>
    </>
  )
}
