import React, { useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { AgentView } from '@linghao-ai/mdui/devtools'
import { ServerView, acceptView, currentView, post, useGuiSession } from '@linghao-ai/mdui/react'
import type { PageRequest } from '@linghao-ai/mdui'
import {
  LayoutDashboard,
  LogOut,
  ScanSearch,
  Building2,
  ContactRound,
  BriefcaseBusiness,
  MessagesSquare,
  ListChecks,
  ScrollText,
  Wallet,
  ChartNoAxesCombined,
  PanelLeft,
  RefreshCw,
  CalendarDays,
  ChevronRight,
  ArrowLeft,
  FlaskConical,
  Sparkles,
  Square,
  Play,
  MessageSquarePlus,
  ArrowUpRight,
  Send,
  Terminal,
} from 'lucide-react'
import { examples, type EventData, type Turn } from '../../agent/examples'
import '@linghao-ai/mdui/style.css'
import './style.css'
import { agentOrigin, basePath, sessionFetch } from './transport'
import { chatKey } from './workspace'
import { AccountGate, Brand } from './auth'

const icons = [
  LayoutDashboard,
  ScanSearch,
  Building2,
  ContactRound,
  BriefcaseBusiness,
  MessagesSquare,
  ListChecks,
  ScrollText,
  Wallet,
  ChartNoAxesCombined,
]
type ChatTurn = Turn & { source: string; error?: boolean }
function Answer({ text }: { text: string }) {
  return (
    <>
      {text
        .split(/(\*\*[^*\n]+\*\*)/g)
        .map((part, i) => (i % 2 ? <strong key={i}>{part.slice(2, -2)}</strong> : part))}
    </>
  )
}
function Workspace({ username, token, logout }: { token: string; username: string; logout: () => void }) {
  const request = useMemo(() => sessionFetch(token), [token])
  const [toast, setToast] = useState('')
  const timer = useRef<number>(0)
  function notify(s: string) {
    window.clearTimeout(timer.current)
    setToast(s)
    timer.current = window.setTimeout(() => setToast(''), 3500)
  }
  const { snapshot: s, connected, dispatch, idle } = useGuiSession(notify, { basePath, fetch: request })
  const [lab, setLab] = useState(location.search.includes('lab=1'))
  const [compact, setCompact] = useState(window.innerWidth < 950)
  const [hover, setHover] = useState<number>()
  useEffect(() => {
    const size = window.matchMedia('(max-width: 950px)')
    const resize = () => setCompact(size.matches)
    size.addEventListener('change', resize)
    return () => size.removeEventListener('change', resize)
  }, [])
  const [mode, setMode] = useState<'offline' | 'pi'>('pi')
  const [ready, setReady] = useState<boolean>()
  const [task, setTask] = useState('')
  const [example, setExample] = useState(examples[0])
  const [busy, setBusy] = useState(false)
  const [logs, setLogs] = useState<string[]>([])
  const [status, setStatus] = useState('')
  const [partial, setPartial] = useState('')
  const [pending, setPending] = useState('')
  const [messages, setMessages] = useState<ChatTurn[]>(() => {
    try {
      return JSON.parse(sessionStorage.getItem(chatKey) || '[]')
    } catch {
      return []
    }
  })
  const controller = useRef<AbortController | null>(null)
  useEffect(() => () => controller.current?.abort(), [])
  const scroll = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    try {
      sessionStorage.setItem(chatKey, JSON.stringify(messages))
    } catch {
      /* The tab can still chat without storage. */
    }
  }, [messages])
  useEffect(() => {
    if (scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight
  }, [messages, pending, partial, status, lab])
  useEffect(() => {
    const update = () =>
      request(agentOrigin + '/status')
        .then((r) => r.json())
        .then((d) => setReady(d.ready))
        .catch(() => setReady(undefined))
    void update()
    const t = setInterval(update, 10000)
    return () => clearInterval(t)
  }, [request])
  async function send(cmd: PageRequest, source: string, version: number) {
    if (controller.current) {
      notify('请先停止当前 Agent 任务')
      return
    }
    try {
      await dispatch(cmd, source, version)
    } catch (e) {
      notify((e as Error).message)
    }
  }
  function toggle() {
    const u = new URL(location.href)
    if (lab) u.searchParams.delete('lab')
    else u.searchParams.set('lab', '1')
    history.replaceState({}, '', u)
    setLab(!lab)
    setHover(undefined)
  }
  async function start() {
    const question = mode === 'offline' ? example : task.trim()
    if (!s || controller.current || !question || ready === undefined) return
    const source = mode === 'offline' ? '离线示例' : ready ? 'DeepSeek Flash' : '本地查询'
    const history = messages
      .filter((m) => !m.error && m.source === source)
      .slice(-10)
      .map((m) => ({ question: m.question, reply: m.reply.slice(0, 4000) }))
    if (mode === 'pi') setTask('')
    setPending(question)
    setStatus('')
    setPartial('')
    let reply = '',
      error = false
    const c = (controller.current = new AbortController())
    setBusy(true)
    setLogs([])
    try {
      await idle()
      let view = currentView(basePath)
      const r = await request(agentOrigin + '/task', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: c.signal,
        body: JSON.stringify({
          mode: mode === 'pi' && !ready ? 'local' : mode,
          task: question,
          history,
          version: s.version,
          view,
        }),
      })
      if (!r.ok || !r.body) throw Error('Agent 服务不可用')
      const reader = r.body.pipeThrough(new TextDecoderStream()).getReader()
      let buffer = ''
      while (true) {
        const { value, done } = await reader.read()
        if (done) break
        buffer += value
        const lines = buffer.split('\n')
        buffer = lines.pop()!
        for (const line of lines) {
          const e: EventData = JSON.parse(line)
          if (e.view) {
            acceptView(e.view, view, basePath)
            view = e.view
          }
          if (e.trace || e.step) setLogs((old) => [...old, e.trace || e.step!].slice(-100))
          if (e.error) throw Error(e.error)
          if (e.step) setStatus(e.step)
          if (e.delta) setPartial((old) => old + e.delta)
          if (e.answer) reply = e.answer
        }
      }
    } catch (e) {
      error = true
      reply = c.signal.aborted ? '任务已停止，已提交的数据会保留。' : (e as Error).message
      c.abort()
    } finally {
      setMessages((old) =>
        [...old, { question, source, reply: reply || '连接中断，请重试。', error: error || !reply }].slice(
          -60,
        ),
      )
      controller.current = null
      setBusy(false)
    }
  }
  if (!s) return <p className="loading">正在连接云帆 CRM…</p>
  const title = s.pageTitle
  const last = s.entries.at(-1)
  const form = !s.navigation
  const now = new Date()
  return (
    <div className={'shell' + (lab ? ' lab' : '') + (compact ? ' compact' : '')}>
      <button className="curtain" aria-label="关闭侧栏" onClick={() => setCompact(true)} />
      <aside className="sidebar">
        <Brand />
        <div className="links">
          {Object.entries(s.routes).map(([path, label], i) => {
            const Icon = icons[i]
            return (
              <React.Fragment key={path}>
                {[1, 7].includes(i) && <small>{i === 1 ? '销售管理' : '经营管理'}</small>}
                <button
                  title={label}
                  className={s.path === path ? 'active' : ''}
                  disabled={form || busy}
                  onClick={() => {
                    if (window.innerWidth < 950) setCompact(true)
                    void send('open(' + JSON.stringify(path) + ')', '人类', s.version)
                  }}
                >
                  <Icon size={18} />
                  <span>{label}</span>
                </button>
              </React.Fragment>
            )
          })}
        </div>
        <div className="account">
          <b>{username[0].toUpperCase()}</b>
          <div title={username}>
            {username}
            <small>CRM 管理员</small>
          </div>
          <button
            type="button"
            className="icon"
            aria-label="退出登录"
            title="退出登录"
            onClick={() => {
              controller.current?.abort()
              logout()
            }}
          >
            <LogOut />
          </button>
        </div>
      </aside>
      <div className="site">
        <div className="topbar">
          <button className="icon" aria-label="切换侧栏" onClick={() => setCompact(!compact)}>
            <PanelLeft />
          </button>
          <span className="crumb">销售中心</span>
          <ChevronRight className="crumb" size={14} />
          <b>{title}</b>
          <div className="spacer" />
          <span className="service">
            <i className={connected ? 'online' : ''} />
            {connected ? '已连接' : '重连中'}
          </span>
          <button
            title="重新载入数据"
            className="icon"
            disabled={busy || form}
            onClick={() => send('open("' + s.path + '")', '人类', s.version)}
          >
            <RefreshCw />
          </button>
          <button className={lab ? 'primary labtoggle' : 'labtoggle'} onClick={toggle}>
            <FlaskConical size={16} />
            {lab ? '返回业务视图' : 'Agent 实验台'}
          </button>
        </div>
        <div className="workspace">
          <div className="business">
            <div className="heading">
              {(s.previousTitle || form) && (
                <button
                  className="icon"
                  disabled={busy}
                  title="返回"
                  onClick={() => send('back()', '人类', s.version)}
                >
                  <ArrowLeft />
                </button>
              )}
              <h1>{title}</h1>
              <div className="spacer" />
              {s.path === '/' ? (
                <span className="date">
                  <CalendarDays size={15} />
                  {now.toLocaleDateString('zh-CN', { month: 'long', day: 'numeric', weekday: 'long' })}
                </span>
              ) : (
                <small>{last?.message}</small>
              )}
            </div>
            <div inert={busy}>
              <ServerView basePath={basePath} fetch={request} send={send} hover={hover} onHover={setHover} />
            </div>
          </div>
          {lab && (
            <div className="tools">
              <section className="card runner">
                <div className="chat-head">
                  <span className="bot-icon">
                    <Sparkles size={18} />
                  </span>
                  <div>
                    <h3>CRM Agent</h3>
                    <small>
                      {ready === undefined
                        ? '正在连接服务'
                        : mode === 'offline'
                          ? 'MarkdownBrowser · 本地脚本'
                          : ready
                            ? 'Pi Agent · DeepSeek Flash'
                            : '未配置模型 · 本地查询'}
                    </small>
                  </div>
                  <button
                    className="icon"
                    title="新对话"
                    aria-label="新对话"
                    disabled={busy}
                    onClick={() => {
                      setMessages([])
                      setTask('')
                      setLogs([])
                      input.current?.focus()
                    }}
                  >
                    <MessageSquarePlus />
                  </button>
                </div>
                <div className="thread" role="log" aria-label="对话记录" ref={scroll}>
                  {!messages.length && !busy && (
                    <div className="welcome">
                      <strong>今天想聊点什么？</strong>
                      <p>可以直接提问，也可以让我操作当前 CRM 页面。</p>
                      {['帮我查一下客户 #101 的资料', '今天有哪些待办？', '分析一下各销售的赢单表现'].map(
                        (t) => (
                          <button
                            key={t}
                            className="prompt"
                            onClick={() => {
                              setMode('pi')
                              setTask(t)
                              requestAnimationFrame(() => input.current?.focus())
                            }}
                          >
                            {t}
                            <ArrowUpRight size={14} />
                          </button>
                        ),
                      )}
                    </div>
                  )}
                  {messages.map((m, i) => (
                    <React.Fragment key={i}>
                      <div className="question">{m.question}</div>
                      <div className={'reply' + (m.error ? ' failed' : '')}>
                        <small>{m.source}</small>
                        <Answer text={m.reply} />
                      </div>
                    </React.Fragment>
                  ))}
                  {busy && (
                    <>
                      <div className="question">{pending}</div>
                      <div className="reply">
                        <small>{status || '思考中…'}</small>
                        <Answer text={partial} />
                        <i className="typing" />
                      </div>
                    </>
                  )}
                </div>
                <div className="composer">
                  {mode === 'pi' ? (
                    <textarea
                      ref={input}
                      aria-label="给 CRM Agent 发消息"
                      placeholder="输入消息，Enter 发送，Shift + Enter 换行"
                      rows={2}
                      maxLength={2000}
                      value={task}
                      onChange={(e) => setTask(e.target.value)}
                      onKeyDown={(e) => {
                        if (
                          e.key === 'Enter' &&
                          !e.shiftKey &&
                          !e.nativeEvent.isComposing &&
                          e.keyCode !== 229
                        ) {
                          e.preventDefault()
                          if (!busy && ready !== undefined) void start()
                        }
                      }}
                    />
                  ) : (
                    <select
                      className="example"
                      aria-label="选择任务"
                      value={example}
                      onChange={(e) => setExample(e.target.value)}
                    >
                      {examples.map((t) => (
                        <option key={t}>{t}</option>
                      ))}
                    </select>
                  )}
                  <div className="composebar">
                    <button
                      className={mode === 'pi' ? 'chosen' : ''}
                      disabled={busy}
                      onClick={() => {
                        setMode('pi')
                        requestAnimationFrame(() => input.current?.focus())
                      }}
                    >
                      <MessagesSquare size={14} />
                      自由对话
                    </button>
                    <button
                      className={mode === 'offline' ? 'chosen' : ''}
                      disabled={busy}
                      onClick={() => setMode('offline')}
                    >
                      <Play size={13} />
                      离线示例
                    </button>
                    {busy ? (
                      <button className="halt" aria-label="停止" onClick={() => controller.current?.abort()}>
                        <Square size={14} />
                        停止
                      </button>
                    ) : (
                      <button
                        className="primary submit-chat"
                        disabled={ready === undefined || (mode === 'offline' ? form : !task.trim())}
                        onClick={start}
                      >
                        <Send size={14} />
                        {mode === 'offline' ? '执行' : '发送'}
                      </button>
                    )}
                  </div>
                </div>
                <small className="privacy">
                  {mode === 'offline'
                    ? form
                      ? '请先关闭当前表单'
                      : '本地脚本会直接操作模拟数据'
                    : ready === undefined
                      ? '等待 Agent 服务连接…'
                      : ready
                        ? '消息、最近 10 轮对话和当前页面将发送给 DeepSeek，可能产生费用。'
                        : '本地模式支持常用 CRM 查询。自由聊天需连接 DeepSeek。'}
                </small>
                {!!logs.length && (
                  <details className="requests">
                    <summary>本轮执行记录 · {logs.length}</summary>
                    <div className="traces">
                      {logs.map((l, i) => (
                        <div key={i}>{l}</div>
                      ))}
                    </div>
                  </details>
                )}
              </section>
              <div className="panel ai">
                <AgentView
                  snapshot={s}
                  send={send}
                  hover={hover}
                  onHover={setHover}
                  notify={notify}
                  expand={null}
                >
                  {null}
                </AgentView>
              </div>
              <div className="card logbox">
                <div className="cap">
                  <Terminal size={17} />
                  <h3>操作日志</h3>
                  <span>
                    HTML {s.tokens.html} · MDL {s.tokens.markdown} tokens
                  </span>
                  <button
                    className="plain"
                    disabled={busy}
                    onClick={() => {
                      setLogs([])
                      void post('clear', {}, { basePath, fetch: request }).catch((e) => notify(e.message))
                    }}
                  >
                    清空
                  </button>
                </div>
                <div>
                  {s.entries
                    .slice()
                    .reverse()
                    .map((e) => (
                      <p key={e.id}>
                        {e.source} · {e.message} <small>{e.command}</small>
                      </p>
                    ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </div>
  )
}
createRoot(document.getElementById('root')!).render(
  <AccountGate>{(access) => <Workspace {...access} />}</AccountGate>,
)
