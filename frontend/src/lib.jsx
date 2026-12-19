import { createContext, useContext, useEffect, useState, useCallback } from 'react'

export const AuthCtx = createContext(null)
export const useAuth = () => useContext(AuthCtx)

export async function api(path, opts = {}) {
  const token = localStorage.getItem('delume_token')
  const res = await fetch('/api' + path, {
    method: opts.method || 'GET',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  })
  if (res.status === 401 && path !== '/auth/login') {
    localStorage.removeItem('delume_token')
    window.location.href = '/login'
    return
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(typeof data.detail === 'string' ? data.detail : 'Something went wrong')
  return data
}

export function useApi(path, deps = []) {
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const load = useCallback(() => {
    if (!path) return
    api(path).then(setData).catch((e) => setError(e.message))
  }, [path])
  useEffect(() => { load() }, [load, ...deps])
  return [data, load, error, setData]
}

let toastFn = null
export function Toaster() {
  const [t, setT] = useState(null)
  useEffect(() => { toastFn = (msg, err) => { setT({ msg, err }); setTimeout(() => setT(null), 3200) } }, [])
  return t ? <div className={'toast' + (t.err ? ' err' : '')}>{t.msg}</div> : null
}
export const toast = (msg, err = false) => toastFn && toastFn(msg, err)

export const inr = (n) => { const v = Math.round(Number(n || 0)); return (v < 0 ? '−₹' : '₹') + Math.abs(v).toLocaleString('en-IN') }
export const todayStr = () => new Date().toLocaleDateString('en-CA')
export const monthStr = () => todayStr().slice(0, 7)
export const fmtDate = (d) => {
  if (!d) return ''
  const dt = new Date(d.length <= 10 ? d + 'T00:00:00' : d)
  return dt.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
}

// ---- outlets / brands ----
// `brand` is the outlet the user is working in: a brand id, or 'all' (owner and multi-outlet staff, for reports).
export function useBrand() {
  const { brands, brand, setBrand } = useAuth()
  const current = brands.find((b) => b.id === brand) || null
  const nameOf = (id) => (id === 'shared' ? 'Shared' : brands.find((b) => b.id === id)?.name || id)
  return { brands, brand, setBrand, current, nameOf, isAll: brand === 'all' }
}

export function BrandMark({ b, size = 30 }) {
  if (!b) return <span style={{ fontWeight: 600 }}>All outlets</span>
  if (b.logo) return <img src={b.logo} alt={b.name} style={{ height: size * 1.25, maxWidth: '100%', objectFit: 'contain' }} />
  if (b.id === 'delume') return <span className="brand" style={{ fontSize: size, padding: 0 }}>delumé<span className="dot">.</span></span>
  return <span className="brand-sans" style={{ fontSize: size * 0.8 }}>{b.name}</span>
}

// Asks the user to pick an outlet on pages that need one (counter, new order, catalog).
export function NeedBrand({ children, what = 'this' }) {
  const { brand, brands, setBrand } = useBrand()
  if (brand !== 'all') return children
  return (
    <div className="card" style={{ textAlign: 'center', padding: 28 }}>
      <h2>Choose an outlet</h2>
      <p className="muted small">{what} belongs to one outlet.</p>
      <div className="row" style={{ justifyContent: 'center' }}>
        {brands.map((b) => <button key={b.id} className="btn ghost" style={{ padding: '14px 22px' }} onClick={() => setBrand(b.id)}><BrandMark b={b} size={22} /></button>)}
      </div>
    </div>
  )
}

export function BrandPill({ id }) {
  const { nameOf, isAll } = useBrand()
  if (!isAll || !id) return null
  return <span className={'pill brand-' + id} style={{ marginLeft: 6 }}>{nameOf(id)}</span>
}
export const SOURCES = ['Walk-in', 'Instagram', 'WhatsApp', 'Google', 'Referral', 'Facebook', 'Repeat customer', 'Other']
export const MODES = ['cash', 'upi', 'card', 'bank']
export const STAGES = [
  ['quoted', 'Quoted'], ['booked', 'Booked'], ['shoot_done', 'Shoot done'], ['selection', 'Selection'],
  ['editing', 'Editing'], ['design', 'Design'], ['approval', 'Client approval'], ['production', 'Production'],
  ['ready', 'Ready'], ['delivered', 'Delivered'], ['closed', 'Closed'],
]
export const stageLabel = (s) => (STAGES.find((x) => x[0] === s) || [s, s === 'cancelled' ? 'Cancelled' : s])[1]
export const stagePill = (s) => {
  if (['delivered', 'closed'].includes(s)) return 'pill good'
  if (s === 'cancelled') return 'pill bad'
  if (s === 'quoted') return 'pill'
  return 'pill accent'
}

// price for a catalog variant: urgent rate, quantity slabs, else base price
export function priceFor(variant, qty = 1, urgent = false) {
  if (!variant) return 0
  if (urgent && variant.urgent_price) return variant.urgent_price
  let p = variant.price || 0
  const slabs = [...(variant.slabs || [])].sort((a, b) => a.min_qty - b.min_qty)
  for (const s of slabs) if (qty >= s.min_qty) p = s.price
  return p
}

export function waLink(mobile, text) {
  const m = String(mobile || '').replace(/\D/g, '')
  const num = m.length === 10 ? '91' + m : m
  return `https://wa.me/${num}?text=${encodeURIComponent(text)}`
}

export function Modal({ title, onClose, children, wide }) {
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" style={wide ? { maxWidth: 820 } : undefined} onClick={(e) => e.stopPropagation()}>
        <div className="row between" style={{ marginBottom: 12 }}>
          <h2 style={{ margin: 0 }}>{title}</h2>
          <button className="btn ghost sm" onClick={onClose}>Close</button>
        </div>
        {children}
      </div>
    </div>
  )
}

export function Field({ label, children }) {
  return <label className="f"><span>{label}</span>{children}</label>
}

export function useForm(initial) {
  const [f, setF] = useState(initial)
  const bind = (k, type) => ({
    value: f[k] ?? '',
    onChange: (e) => setF({ ...f, [k]: type === 'number' ? Number(e.target.value) : type === 'check' ? e.target.checked : e.target.value }),
    ...(type === 'check' ? { checked: !!f[k] } : {}),
  })
  return [f, setF, bind]
}

// ---- WhatsApp billing ----
// Opens WhatsApp with the bill summary and a link to the full bill (no login needed to view).
export async function sendBillWhatsApp(o, b, mobileOverride) {
  const mobile = mobileOverride || o.customer_mobile
  if (!mobile) { toast('Add the customer\'s mobile number first', true); return false }
  let token = o.share_token
  if (!token) token = (await api(`/orders/${o.id}/share`)).token
  const isQuote = o.stage === 'quoted'
  const name = (o.customer_name || '').split(' ')[0]
  const greet = name && name !== 'Walk-in' ? `Hello ${name}` : 'Hello'
  const lines = (o.items || []).map((i) => `• ${i.name}${i.variant ? ' — ' + i.variant : ''} × ${i.qty}  ${inr(i.qty * i.price)}`).join('\n')
  const upi = b?.upi_id
  const money = isQuote
    ? `*Total ${inr(o.total)}*`
    : `*Total ${inr(o.total)}*  ·  Paid ${inr(o.paid)}${o.balance > 0 ? `  ·  *Balance ${inr(o.balance)}*` : ''}`
  const text = [
    `${greet}, thank you for choosing ${b?.name || 'us'}!`,
    '',
    `${isQuote ? 'Quotation' : 'Bill'} ${o.order_no} · ${fmtDate(o.order_date)}`,
    lines,
    '',
    money,
    o.balance > 0 && upi ? `Pay by UPI: ${upi}` : '',
    '',
    `View / download: ${window.location.origin}/b/${token}`,
    '',
    b?.tagline ? `${b.tagline} — ${b.name}` : `— ${b?.name || ''}`,
  ].filter((x, i, a) => !(x === '' && a[i - 1] === '')).join('\n')
  window.open(waLink(mobile, text), '_blank')
  return true
}
