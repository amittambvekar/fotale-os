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

export const inr = (n) => '₹' + Math.round(Number(n || 0)).toLocaleString('en-IN')
export const todayStr = () => new Date().toLocaleDateString('en-CA')
export const monthStr = () => todayStr().slice(0, 7)
export const fmtDate = (d) => {
  if (!d) return ''
  const dt = new Date(d.length <= 10 ? d + 'T00:00:00' : d)
  return dt.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
}

export const VERTICALS = ['delumé Studios', 'delumé Weddings', 'delumé Films', 'delumé Commercial', 'delumé Creative']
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

export function Modal({ title, onClose, children }) {
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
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
