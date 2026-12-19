import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api, inr, useApi, toast, priceFor, Field, MODES } from '../lib.jsx'
import { ItemPicker, ItemsTable } from './Orders.jsx'

const QUICK = ['Passport size photos', 'Visa photos', 'ID card photos', 'Stamp size photos', 'Mobile prints 4x6']

export default function Counter() {
  const nav = useNavigate()
  const [catalog] = useApi('/catalog')
  const [items, setItems] = useState([])
  const [cust, setCust] = useState({ name: '', mobile: '' })
  const [mode, setMode] = useState('upi')
  const [discount, setDiscount] = useState(0)
  const [busy, setBusy] = useState(false)
  const quick = useMemo(() => (catalog || []).filter((c) => QUICK.includes(c.name)), [catalog])

  const addQuick = (item, v) => {
    // merge repeated mobile-print taps so slab pricing applies
    const idx = items.findIndex((i) => i.item_id === item.id && i.variant === v.name && !i.urgent)
    if (idx >= 0 && item.price_type === 'slab') {
      const next = [...items]
      const qty = next[idx].qty + 1
      next[idx] = { ...next[idx], qty, price: priceFor(v, qty) }
      setItems(next)
    } else {
      setItems([...items, { item_id: item.id, name: item.name, variant: v.name, line_type: item.line_type, category: item.category, qty: 1, price: priceFor(v, 1), urgent: false }])
    }
  }
  const subtotal = items.reduce((s, i) => s + i.qty * i.price, 0)
  const total = Math.max(subtotal - Number(discount || 0), 0)

  const checkout = async () => {
    if (!items.length) return toast('Add items first', true)
    setBusy(true)
    try {
      let customer
      if (cust.name || cust.mobile) {
        customer = await api('/customers', { method: 'POST', body: { name: cust.name || 'Walk-in customer', mobile: cust.mobile, source: 'Walk-in' } })
      } else {
        const found = await api('/customers?q=' + encodeURIComponent('Walk-in customer'))
        customer = found.find((c) => c.name === 'Walk-in customer' && !c.mobile) ||
          await api('/customers', { method: 'POST', body: { name: 'Walk-in customer', source: 'Walk-in' } })
      }
      const o = await api('/orders', { method: 'POST', body: { customer_id: customer.id, items, discount: Number(discount || 0), counter: true, payment_mode: mode, vertical: 'delumé Studios' } })
      toast(`Paid ${inr(total)} · ${o.order_no}`)
      setItems([]); setCust({ name: '', mobile: '' }); setDiscount(0)
      if (window.confirm('Sale saved. Print bill?')) window.open('/print/' + o.id + '?type=invoice', '_blank')
    } catch (e) { toast(e.message, true) }
    setBusy(false)
  }

  return (
    <div>
      <h1>Counter sale</h1>
      <p className="muted small">Walk-in sales are paid in full and closed instantly. Tap to add; repeated 4x6 taps apply the bulk rate automatically.</p>
      <div className="quick" style={{ marginBottom: 14 }}>
        {quick.flatMap((item) => item.variants.map((v) => (
          <button key={item.id + v.name} onClick={() => addQuick(item, v)}>
            <div className="small muted">{item.name.replace(' photos', '').replace('Mobile prints ', 'Print ')}</div>
            <div>{v.name}</div>
            <div className="p">{inr(v.price)}</div>
          </button>
        )))}
      </div>
      <details className="card"><summary style={{ cursor: 'pointer', fontWeight: 600 }}>Add any other item</summary>
        <div style={{ marginTop: 12 }}><ItemPicker catalog={catalog} onAdd={(i) => setItems([...items, i])} /></div>
      </details>
      <div className="card">
        <ItemsTable items={items} onRemove={(idx) => setItems(items.filter((_, i) => i !== idx))} />
      </div>
      <div className="card">
        <div className="grid g2 stack">
          <Field label="Customer name (optional)"><input value={cust.name} onChange={(e) => setCust({ ...cust, name: e.target.value })} /></Field>
          <Field label="Mobile (optional)"><input value={cust.mobile} inputMode="numeric" onChange={(e) => setCust({ ...cust, mobile: e.target.value })} /></Field>
          <Field label="Payment mode"><select value={mode} onChange={(e) => setMode(e.target.value)}>{MODES.map((m) => <option key={m} value={m}>{m.toUpperCase()}</option>)}</select></Field>
          <Field label="Discount (₹)"><input type="number" value={discount} onChange={(e) => setDiscount(e.target.value)} /></Field>
        </div>
        <div className="row between">
          <div style={{ fontFamily: 'var(--serif)', fontSize: 28 }}>{inr(total)}</div>
          <button className="btn accent" onClick={checkout} disabled={busy || !items.length}>{busy ? 'Saving…' : 'Take payment & close'}</button>
        </div>
      </div>
    </div>
  )
}
