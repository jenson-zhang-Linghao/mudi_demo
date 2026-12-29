import { MarkdownBrowser } from '@linghao-ai/markdown-browser'
import { sessionTransport } from './session'
import { localQuery } from './local'
import { offline } from './offline'
import { pi } from './pi'
import type { EventData, Turn } from './examples'
export function run(
  { url, authorization }: { url: string; authorization: string },
  task: string,
  mode: 'offline' | 'pi' | 'local',
  signal: AbortSignal,
  emit: (e: EventData) => void,
  start?: { version: number; view: string },
  history: Turn[] = [],
  key?: string,
) {
  const browser = new MarkdownBrowser({
    url,
    ...sessionTransport(url, authorization),
    start,
    signal,
    onView: (view) => emit({ view }),
    trace: (r) => emit({ trace: [r.method, r.path, r.status, r.body].filter(Boolean).join(' ') }),
  })
  if (mode === 'local') return localQuery(browser, task, history)
  const note = (step: string) => emit({ step })
  return mode === 'pi'
    ? pi(browser, task, note, signal, key, undefined, history, (delta) => emit({ delta }))
    : offline(browser, task, note)
}
