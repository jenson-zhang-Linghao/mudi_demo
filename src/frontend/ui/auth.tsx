import React, { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowRight, Eye, EyeOff, LockKeyhole, UserRound, ShieldCheck } from 'lucide-react'
import { basePath } from './transport'
import { clearWorkspace } from './workspace'
import './auth.css'

type State = { setup: boolean; user: string | null; expires?: number; token?: string }
type Access = { token: string; username: string; logout: () => void }
const storageKey = 'crm.token.v1'
function storedToken() {
  return sessionStorage.getItem(storageKey) ?? localStorage.getItem(storageKey) ?? undefined
}
function forget(token?: string) {
  if (!token) return
  for (const store of [sessionStorage, localStorage])
    if (store.getItem(storageKey) === token) store.removeItem(storageKey)
}
async function request(path: 'session' | 'setup' | 'login' | 'logout', body?: object, token?: string) {
  const headers = new Headers()
  if (body) headers.set('Content-Type', 'application/json')
  if (token) headers.set('Authorization', 'Bearer ' + token)
  const response = await fetch('/auth/' + path, {
    method: body ? 'POST' : 'GET',
    headers,
    body: JSON.stringify(body),
    credentials: 'omit',
    redirect: 'error',
    cache: 'no-store',
  })
  const data = await response.json()
  if (!response.ok) throw Error(data.error || '请求失败')
  return data as State
}

export function AccountGate({ children }: { children: (access: Access) => React.ReactNode }) {
  const [state, setState] = useState<State>()
  const [error, setError] = useState('')
  const seq = useRef(0)
  const sync = useCallback(async () => {
    const n = ++seq.current
    try {
      const token = storedToken()
      const data = await request('session', undefined, token)
      if (n !== seq.current) return
      if (!data.user) {
        forget(token)
        clearWorkspace(sessionStorage, basePath)
      }
      setState({ ...data, token: data.user ? token : undefined })
      setError('')
    } catch {
      if (n === seq.current) setError('无法连接 CRM 服务，请检查服务是否启动。')
    }
  }, [])
  useEffect(() => {
    const other = (e: StorageEvent) => {
      if ((e.key === storageKey || e.key === null) && !sessionStorage.getItem(storageKey)) {
        clearWorkspace(sessionStorage, basePath)
        setState(undefined)
        void sync()
      }
    }
    const focus = () => {
      if (!document.hidden) void sync()
    }
    window.addEventListener('storage', other)
    document.addEventListener('visibilitychange', focus)
    window.addEventListener('crm-unauthorized', sync)
    void sync()
    return () => {
      window.removeEventListener('storage', other)
      document.removeEventListener('visibilitychange', focus)
      window.removeEventListener('crm-unauthorized', sync)
    }
  }, [sync])
  useEffect(() => {
    if (!state?.expires) return
    const t = setTimeout(sync, Math.max(100, state.expires - Date.now() + 100))
    return () => clearTimeout(t)
  }, [state?.expires, sync])
  function change(data: State, remember = false) {
    if (data.token) {
      const store = remember ? localStorage : sessionStorage
      store.setItem(storageKey, data.token)
    }
    ++seq.current
    clearWorkspace(sessionStorage, basePath)
    setError('')
    setState(data)
  }
  const logout = async () => {
    try {
      await request('logout', {}, state?.token)
      forget(state?.token)
      change({ setup: false, user: null })
    } catch {
      setError('退出失败，请检查服务连接后重试。')
    }
  }
  if (!state)
    return (
      <div className="loading">
        {error || '正在连接云帆 CRM…'}
        {error && <button onClick={sync}>重试</button>}
      </div>
    )
  if (!state.user || !state.token) return <Login setup={state.setup} onDone={change} refresh={sync} />
  return (
    <>
      {children({ username: state.user, token: state.token, logout })}
      {error && (
        <div className="toast" role="alert">
          {error}
        </div>
      )}
    </>
  )
}

export function Brand() {
  return (
    <div className="brand">
      <svg width="35" height="35" viewBox="0 0 36 36" aria-hidden>
        <rect width="36" height="36" rx="10" fill="#3961f6" />
        <path d="M6 25 22 6l-5 19Z" fill="white" />
        <path d="M20 25 24 12l6 13Z" fill="#97eaff" />
        <path d="M6 27h24l-4 3H11Z" fill="white" />
      </svg>
      <b>
        云帆 <span>CRM</span>
      </b>
    </div>
  )
}
function Login({
  setup,
  onDone,
  refresh,
}: {
  setup: boolean
  onDone: (s: State, remember: boolean) => void
  refresh: () => void
}) {
  const [show, setShow] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    const form = new FormData(e.currentTarget)
    const password = form.get('password')
    if (setup && password !== form.get('confirm')) {
      setError('两次输入的密码不一致')
      return
    }
    setBusy(true)
    setError('')
    try {
      const remember = form.has('remember')
      onDone(
        await request(setup ? 'setup' : 'login', {
          username: form.get('username'),
          password,
          remember,
        }),
        remember,
      )
    } catch (e) {
      setError(e instanceof TypeError ? '暂时无法连接服务，请稍后再试。' : (e as Error).message)
      refresh()
    } finally {
      setBusy(false)
    }
  }
  return (
    <main className="login-screen">
      <div className="login-box">
        <Brand />
        <form className="login-form" onSubmit={submit}>
          <h1>{setup ? '创建管理员账号' : '欢迎回来'}</h1>
          <p>
            {setup ? '首次使用，请设置本机 CRM 的登录账号和密码。' : '登录后继续管理客户、商机和销售任务。'}
          </p>
          <label htmlFor="username">账号</label>
          <div className="login-input">
            <UserRound />
            <input
              autoFocus
              required
              minLength={2}
              maxLength={32}
              autoComplete="username"
              name="username"
              id="username"
              placeholder={setup ? '设置账号，2 至 32 位' : '请输入账号'}
            />
          </div>
          <label htmlFor="password">密码</label>
          <div className="login-input">
            <LockKeyhole />
            <input
              required
              minLength={setup ? 8 : 1}
              maxLength={128}
              autoComplete={setup ? 'new-password' : 'current-password'}
              name="password"
              id="password"
              type={show ? 'text' : 'password'}
              placeholder={setup ? '设置至少 8 位密码' : '请输入密码'}
            />
            <button
              className="icon"
              type="button"
              aria-label={show ? '隐藏密码' : '显示密码'}
              onClick={() => setShow(!show)}
            >
              {show ? <EyeOff /> : <Eye />}
            </button>
          </div>
          {setup && (
            <>
              <label htmlFor="confirm">确认密码</label>
              <div className="login-input">
                <LockKeyhole />
                <input
                  required
                  maxLength={128}
                  autoComplete="new-password"
                  id="confirm"
                  name="confirm"
                  type={show ? 'text' : 'password'}
                  placeholder="请再次输入密码"
                />
              </div>
            </>
          )}
          <label className="remember">
            <input name="remember" type="checkbox" />
            保持登录 7 天
          </label>
          {error && <div role="alert">{error}</div>}
          <button className="primary" disabled={busy}>
            {busy ? '正在验证…' : setup ? '创建账号并登录' : '登录'}
            <ArrowRight size={17} />
          </button>
        </form>
        <div className="login-foot">
          <ShieldCheck size={15} />
          账号由本机验证，密码不会发送给 AI 模型
        </div>
      </div>
    </main>
  )
}
