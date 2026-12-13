import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { toast } from 'sonner'
import { toSafeDisplayLine } from '../../../../../../shared/text/display-text-safety'

export type PluginMention = {
  key: string
  title: string
  detail: string
  group: string
  select: () => Promise<string>
}

const EMPTY: PluginMention[] = []

function field(value: unknown, limit: number): string {
  return typeof value === 'string' ? toSafeDisplayLine(value.slice(0, limit)) : ''
}

async function listPluginMentions(): Promise<PluginMention[]> {
  const api = window.api?.plugins
  if (!api) {
    return []
  }
  const sources = (await api.list()).flatMap((plugin) =>
    plugin.status === 'idle' || plugin.status === 'running'
      ? plugin.commands
          .filter((command) => command.mentionSource && command.handler.type === 'worker')
          .map(({ id }) => ({ pluginKey: plugin.pluginKey, commandId: id }))
      : []
  )
  const groups = await Promise.all(
    sources.map(async (source) => {
      const invoke = (args: unknown) => api.invokeCommand({ ...source, args })
      const result = await invoke({ operation: 'list' }).catch(() => null)
      if (!Array.isArray(result)) {
        return []
      }
      const seen = new Set<string>()
      return result.slice(0, 1000).flatMap((row): PluginMention[] => {
        const id = row?.id
        const title = field(row?.title, 180)
        if (
          typeof id !== 'string' ||
          id.length === 0 ||
          id.length > 256 ||
          seen.has(id) ||
          !title
        ) {
          return []
        }
        seen.add(id)
        const group = field(row.group, 60)
        const detail = field(row.detail, 256)
        return [
          {
            key: `\0plugin-mention:${JSON.stringify([source.pluginKey, source.commandId, id])}`,
            title,
            detail,
            group,
            async select() {
              const selected = await invoke({ operation: 'select', id })
              if (typeof selected !== 'string' || !selected.trim() || selected.length > 2048) {
                throw new Error('The mention source did not return a reference')
              }
              return selected
            }
          }
        ]
      })
    })
  )
  return groups.flat()
}

export function usePluginMentionSelection({
  rows,
  draft,
  caret,
  composerId,
  completeMention
}: {
  rows: readonly PluginMention[]
  draft: string
  caret: number
  composerId: string
  completeMention: (path: string, token: string) => void
}): (key: string) => boolean {
  const t = useTranslate()
  const pending = useRef<object | null>(null)
  useLayoutEffect(() => {
    pending.current = null
    return () => {
      pending.current = null
    }
  }, [draft, caret, composerId, rows])

  return useCallback(
    (key: string) => {
      const row = rows.find((item) => item.key === key)
      if (!row) {
        return false
      }
      const selection = {}
      pending.current = selection
      void row.select().then(
        (token) => {
          if (pending.current === selection) {
            completeMention('', token)
          }
        },
        () => {
          if (pending.current === selection) {
            toast.error(
              t(
                'components.native-chat.composer.pluginMentionFailed',
                'Could not select this item. Open @ and try again.'
              )
            )
          }
        }
      )
      return true
    },
    [completeMention, rows, t]
  )
}

export function usePluginMentions(query: string | null): PluginMention[] {
  const open = query !== null
  const [rows, setRows] = useState(EMPTY)
  useEffect(() => {
    if (!open) {
      setRows(EMPTY)
      return
    }
    let current = true
    void listPluginMentions().then(
      (items) => {
        if (current) {
          setRows(items)
        }
      },
      () => {
        if (current) {
          setRows(EMPTY)
        }
      }
    )
    return () => {
      current = false
    }
  }, [open])

  return useMemo(() => {
    if (query === null) {
      return EMPTY
    }
    const term = query.toLowerCase().trim()
    return rows.filter(({ title, detail, group }) =>
      `${title} ${detail} ${group}`.toLowerCase().includes(term)
    )
  }, [query, rows])
}
