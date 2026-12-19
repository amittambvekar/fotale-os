import { useEffect, useState } from 'react'
import { NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { api, AuthCtx, Toaster, toast, BrandMark } from './lib.jsx'
import Dashboard from './pages/Dashboard.jsx'
import { OrdersList, OrderForm, OrderDetail } from './pages/Orders.jsx'
import Counter from './pages/Counter.jsx'
import Calendar from './pages/Calendar.jsx'
import { Enquiries, Customers, CustomerDetail } from './pages/Crm.jsx'
import { Expenses, Pnl } from './pages/Money.jsx'
import { Catalog, Team, Settings, More } from './pages/Admin.jsx'
import PrintOrder, { PublicBill } from './pages/Print.jsx'
import Closing from './pages/Closing.jsx'
import Purchases from './pages/Purchases.jsx'

const money = ['owner', 'frontdesk']

function Login({ onLogin }) {
  const [mobile, setMobile] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [brands, setBrands] = useState([])
  useEffect(() => { fetch('/api/public/brands').then((r) => r.json()).then(setBrands).catch(() => {}) }, [])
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
        <div className="row" style={{ justifyContent: 'center', gap: 22, alignItems: 'center', marginBottom: 6 }}>
          {(brands.length ? brands : [{ id: 'delume', name: 'delumé' }]).map((b, i) => (
            <span key={b.id} className="row" style={{ gap: 22 }}>
              {i > 0 && <span className="muted" style={{ fontSize: 28, fontWeight: 300 }}>·</span>}
              <BrandMark b={b} size={b.id === 'delume' ? 46 : 32} />
            </span>
          ))}
        </div>
        <div className="label-caps" style={{ letterSpacing: 4, margin: '6px 0 26px' }}>Studio management</div>
        <div className="card" style={{ textAlign: 'left' }}>
          <label className="f"><span>Mobile number</span><input value={mobile} onChange={(e) => setMobile(e.target.value)} autoFocus /></label>
          <label className="f"><span>Password</span><input type="password" value={password} onChange={(e) => setPassword(e.target.value)} /></label>
          <button className="btn block" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
        </div>
      </form>
    </div>
  )
}

function BrandSwitcher({ brands, brand, setBrand, allowAll }) {
  if (brands.length < 2) return null
  return (
    <div className="switcher">
      {allowAll && <button className={brand === 'all' ? 'on' : ''} onClick={() => setBrand('all')}>All</button>}
      {brands.map((b) => <button key={b.id} className={brand === b.id ? 'on' : ''} onClick={() => setBrand(b.id)}>{b.name}</button>)}
    </div>
  )
}

function Shell({ user, logout, brands, brand, setBrand, children }) {
  const isMoney = money.includes(user.role)
  const isOwner = user.role === 'owner'
  const isBuyer = user.role === 'purchase'
  const current = brands.find((b) => b.id === brand)
  const side = isBuyer ? [['/purchases', 'Purchases']] : [
    ...(isMoney ? [['/', 'Dashboard'], ['/counter', 'Counter sale'], ['/closing', 'Day closing']] : []),
    ['/orders', 'Orders'], ['/calendar', 'Calendar'],
    ...(isMoney ? [['/enquiries', 'Enquiries'], ['/customers', 'Customers'], ['/expenses', 'Expenses']] : []),
    ...(isOwner ? [['/pnl', 'P&L'], ['/purchases', 'Purchases · central'], ['/catalog', 'Catalog'], ['/team', 'Team'], ['/settings', 'Settings']] : []),
  ]
  const bottom = isBuyer ? [['/purchases', '▦', 'Purchases'], ['/more', '≡', 'More']] : isMoney
    ? [['/', '◐', 'Home'], ['/orders', '▤', 'Orders'], ['/counter', '＋', 'Counter'], ['/calendar', '◷', 'Calendar'], ['/more', '≡', 'More']]
    : [['/orders', '▤', 'Orders'], ['/calendar', '◷', 'Calendar'], ['/more', '≡', 'More']]
  const switcher = isBuyer ? null : <BrandSwitcher brands={brands} brand={brand} setBrand={setBrand} allowAll={brands.length > 1} />
  return (
    <div className="app">
      <aside className="sidebar">
        <div style={{ padding: '0 10px 4px', minHeight: 44 }}><BrandMark b={current} size={32} /></div>
        <div className="brand-tag">{isBuyer ? 'Central purchasing' : current ? current.tagline : 'delumé · Photoplus'}</div>
        <div style={{ padding: '0 6px 12px' }}>{switcher}</div>
        <nav className="nav">
          {side.map(([to, l]) => <NavLink key={to} to={to} end={to === '/'}>{l}</NavLink>)}
          <div className="section">{user.name} · {user.role}</div>
          <a href="#" onClick={(e) => { e.preventDefault(); logout() }}>Sign out</a>
        </nav>
      </aside>
      <header className="topbar">
        <BrandMark b={current} size={24} />
        {switcher}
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
  const [brands, setBrands] = useState(null)
  const [brand, setBrandState] = useState(localStorage.getItem('brand') || 'delume')
  const nav = useNavigate()
  const loc = useLocation()
  useEffect(() => {
    if (!localStorage.getItem('delume_token')) { setUser(null); return }
    api('/auth/me').then(setUser).catch(() => setUser(null))
  }, [])
  const loadBrands = () => api('/brands').then((bs) => {
    setBrands(bs)
    if (bs.length === 1 && brand !== bs[0].id) setBrand(bs[0].id) // staff work at one outlet only
    else if (brand !== 'all' && !bs.find((b) => b.id === brand) && bs[0]) setBrand(bs[0].id)
  })
  useEffect(() => { if (user) loadBrands() }, [user])
  const setBrand = (b) => { localStorage.setItem('brand', b); setBrandState(b) }
  useEffect(() => { document.documentElement.dataset.brand = brand }, [brand])
  const logout = () => { localStorage.removeItem('delume_token'); setUser(null); setBrands(null); nav('/login') }

  if (loc.pathname.startsWith('/b/')) return <Routes><Route path="/b/:token" element={<PublicBill />} /></Routes>
  if (user === undefined) return <div className="empty">Loading…</div>
  if (!user) return <><Routes><Route path="*" element={<Login onLogin={(u) => { setUser(u); nav('/') }} />} /></Routes><Toaster /></>
  if (!brands) return <div className="empty">Loading…</div>

  const ctx = { user, logout, brands, brand, setBrand, reloadBrands: loadBrands }
  if (loc.pathname.startsWith('/print/')) {
    return <AuthCtx.Provider value={ctx}><Routes><Route path="/print/:id" element={<PrintOrder />} /></Routes></AuthCtx.Provider>
  }
  const isMoney = money.includes(user.role)
  const isOwner = user.role === 'owner'
  if (user.role === 'purchase') return (
    <AuthCtx.Provider value={ctx}>
      <Shell user={user} logout={logout} brands={brands} brand={brand} setBrand={setBrand}>
        <Routes>
          <Route path="/purchases" element={<Purchases />} />
          <Route path="/more" element={<More />} />
          <Route path="*" element={<Navigate to="/purchases" />} />
        </Routes>
      </Shell>
      <Toaster />
    </AuthCtx.Provider>
  )
  return (
    <AuthCtx.Provider value={ctx}>
      <Shell user={user} logout={logout} brands={brands} brand={brand} setBrand={setBrand}>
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
            <Route path="/closing" element={<Closing />} />
            <Route path="/enquiries" element={<Enquiries />} />
            <Route path="/customers" element={<Customers />} />
            <Route path="/customers/:id" element={<CustomerDetail />} />
            <Route path="/expenses" element={<Expenses />} />
          </>}
          {isOwner && <>
            <Route path="/pnl" element={<Pnl />} />
            <Route path="/purchases" element={<Purchases />} />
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
