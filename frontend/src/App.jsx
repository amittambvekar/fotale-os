import { useEffect, useState } from 'react'
import { NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { api, AuthCtx, Toaster, toast } from './lib.jsx'
import Dashboard from './pages/Dashboard.jsx'
import { OrdersList, OrderForm, OrderDetail } from './pages/Orders.jsx'
import Counter from './pages/Counter.jsx'
import Calendar from './pages/Calendar.jsx'
import { Enquiries, Customers, CustomerDetail } from './pages/Crm.jsx'
import { Expenses, Pnl } from './pages/Money.jsx'
import { Catalog, Team, Settings, More } from './pages/Admin.jsx'
import PrintOrder from './pages/Print.jsx'

const money = ['owner', 'frontdesk']

function Login({ onLogin }) {
  const [mobile, setMobile] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async (e) => {
    e.preventDefault()
    setBusy(true)
    try {
      const r = await api('/auth/login', { method: 'POST', body: { mobile, password } })
      localStorage.setItem('delume_token', r.token)
      onLogin(r.user)
    } catch (err) { toast(err.message, true) }
    setBusy(false)
  }
  return (
    <div className="login">
      <form className="box" onSubmit={submit}>
        <div className="logo">delumé<span className="dot">.</span></div>
        <div className="label-caps" style={{ letterSpacing: 4, marginTop: -4 }}>Photography</div>
        <div className="tag">Life, painted in light.</div>
        <div className="card" style={{ textAlign: 'left' }}>
          <label className="f"><span>Mobile number</span><input value={mobile} onChange={(e) => setMobile(e.target.value)} inputMode="numeric" autoFocus /></label>
          <label className="f"><span>Password</span><input type="password" value={password} onChange={(e) => setPassword(e.target.value)} /></label>
          <button className="btn block" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
        </div>
      </form>
    </div>
  )
}

function Shell({ user, logout, children }) {
  const isMoney = money.includes(user.role)
  const isOwner = user.role === 'owner'
  const side = [
    ...(isMoney ? [['/', 'Dashboard'], ['/counter', 'Counter sale']] : []),
    ['/orders', 'Orders'], ['/calendar', 'Calendar'],
    ...(isMoney ? [['/enquiries', 'Enquiries'], ['/customers', 'Customers'], ['/expenses', 'Expenses']] : []),
    ...(isOwner ? [['/pnl', 'P&L'], ['/catalog', 'Catalog'], ['/team', 'Team'], ['/settings', 'Settings']] : []),
  ]
  const bottom = isMoney
    ? [['/', '◐', 'Home'], ['/orders', '▤', 'Orders'], ['/counter', '＋', 'Counter'], ['/calendar', '◷', 'Calendar'], ['/more', '≡', 'More']]
    : [['/orders', '▤', 'Orders'], ['/calendar', '◷', 'Calendar'], ['/more', '≡', 'More']]
  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">delumé<span className="dot">.</span></div>
        <div className="brand-tag">Life, painted in light.</div>
        <nav className="nav">
          {side.map(([to, l]) => <NavLink key={to} to={to} end={to === '/'}>{l}</NavLink>)}
          <div className="section">{user.name} · {user.role}</div>
          <a href="#" onClick={(e) => { e.preventDefault(); logout() }}>Sign out</a>
        </nav>
      </aside>
      <header className="topbar">
        <div className="brand">delumé<span className="dot">.</span></div>
        <span className="small muted">{user.name}</span>
      </header>
      <main className="main">{children}</main>
      <nav className="bottomnav">
        {bottom.map(([to, ic, l]) => <NavLink key={to} to={to} end={to === '/'}><span className="ic">{ic}</span>{l}</NavLink>)}
      </nav>
    </div>
  )
}

export default function App() {
  const [user, setUser] = useState(undefined)
  const nav = useNavigate()
  const loc = useLocation()
  useEffect(() => {
    if (!localStorage.getItem('delume_token')) { setUser(null); return }
    api('/auth/me').then(setUser).catch(() => setUser(null))
  }, [])
  const logout = () => { localStorage.removeItem('delume_token'); setUser(null); nav('/login') }

  if (user === undefined) return <div className="empty">Loading…</div>
  if (!user) return <><Routes><Route path="*" element={<Login onLogin={(u) => { setUser(u); nav('/') }} />} /></Routes><Toaster /></>

  if (loc.pathname.startsWith('/print/')) {
    return <AuthCtx.Provider value={{ user }}><Routes><Route path="/print/:id" element={<PrintOrder />} /></Routes></AuthCtx.Provider>
  }
  const isMoney = money.includes(user.role)
  const isOwner = user.role === 'owner'
  return (
    <AuthCtx.Provider value={{ user, logout }}>
      <Shell user={user} logout={logout}>
        <Routes>
          <Route path="/" element={isMoney ? <Dashboard /> : <Navigate to="/orders" />} />
          <Route path="/orders" element={<OrdersList />} />
          <Route path="/orders/new" element={<OrderForm />} />
          <Route path="/orders/:id" element={<OrderDetail />} />
          <Route path="/orders/:id/edit" element={<OrderForm />} />
          <Route path="/calendar" element={<Calendar />} />
          <Route path="/more" element={<More />} />
          {isMoney && <>
            <Route path="/counter" element={<Counter />} />
            <Route path="/enquiries" element={<Enquiries />} />
            <Route path="/customers" element={<Customers />} />
            <Route path="/customers/:id" element={<CustomerDetail />} />
            <Route path="/expenses" element={<Expenses />} />
          </>}
          {isOwner && <>
            <Route path="/pnl" element={<Pnl />} />
            <Route path="/catalog" element={<Catalog />} />
            <Route path="/team" element={<Team />} />
            <Route path="/settings" element={<Settings />} />
          </>}
          <Route path="*" element={<Navigate to="/" />} />
        </Routes>
      </Shell>
      <Toaster />
    </AuthCtx.Provider>
  )
}
