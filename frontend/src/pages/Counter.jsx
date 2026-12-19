import { useMemo, useState } from 'react'
import { api, inr, useApi, useBrand, NeedBrand, toast, priceFor, Field, MODES, sendBillWhatsApp } from '../lib.jsx'
import { ItemPicker, ItemsTable } from './Orders.jsx'

// One-tap buttons per outlet (by catalog item name).
const QUICK = {
  photoplus: ['Passport size photos', 'Visa photos', 'ID card photos', 'Stamp size photos', 'Mobile prints 4x6'],
  delume: ['Portrait photography', 'Extra print with portrait'],
}
const INTERESTS = ['Newborn', 'Maternity', 'Kids / cake smash', 'Family', 'Couple / pre-wedding', 'Portfolio', 'Wedding']

export default function Counter() {
  return <NeedBrand what="A counter sale"><CounterInner /></NeedBrand>
}

function CounterInner() {
  const { current: b, brands } = useBrand()
  const [catalog] = useApi('/catalog?brand=' + b.id, [b.id])
  const [items, setItems] = useState([])
  const [cust, setCust] = useState({ name: '', mobile: '' })
  const [mode, setMode] = useState('upi')
  const [discount, setDiscount] = useState(0)
  const [lead, setLead] = useState({ on: false, interest: 'Newborn', note: '' })
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(null) // last completed sale
  const quick = useMemo(() => (catalog || []).filter((c) => (QUICK[b.id] || []).includes(c.name)), [catalog, b.id])
  const studio = brands.find((x) => x.id === 'delume')

  const addQuick = (item, v) => {
    // repeated taps on a slab-priced item merge, so the bulk rate applies automatically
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
    if (lead.on && (!cust.name || !cust.mobile)) return toast('Name and mobile are needed to pass the lead to delumé', true)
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
      const o = await api('/orders', { method: 'POST', body: { brand: b.id, customer_id: customer.id, items, discount: Number(discount || 0), counter: true, payment_mode: mode } })
      if (lead.on && studio) {
        await api('/enquiries', { method: 'POST', body: { brand: 'delume', name: cust.name, mobile: cust.mobile, source: 'Photoplus referral', referred_by_brand: b.id, interest: lead.interest, notes: lead.note, status: 'new' } })
      }
      toast(`Paid ${inr(total)} · ${o.order_no}${lead.on ? ' · lead sent to delumé' : ''}`)
      setDone({ o, mobile: cust.mobile, lead: lead.on })
      setItems([]); setCust({ name: '', mobile: '' }); setDiscount(0); setLead({ on: false, interest: 'Newborn', note: '' })
    } catch (e) { toast(e.message, true) }
    setBusy(false)
  }

  if (done) return <SaleDone done={done} b={b} onNext={() => setDone(null)} />
  return (
    <div>
      <div className="label-caps">{b.name}</div>
      <h1>Counter sale</h1>
      <p className="muted small">Walk-in sales are paid in full and closed instantly. Repeated 4x6 taps apply the bulk rate automatically.</p>
      <div className="pos">
      <div className="pos-left">
      {quick.length > 0 && (
        <div className="quick" style={{ marginBottom: 14 }}>
          {quick.flatMap((item) => item.variants.map((v) => (
            <button key={item.id + v.name} onClick={() => addQuick(item, v)}>
              <div className="small muted">{item.name.replace(' photos', '').replace('Mobile prints ', 'Print ')}</div>
              <div>{v.name}</div>
              <div className="p">{v.price ? inr(v.price) : '—'}</div>
            </button>
          )))}
        </div>
      )}
      <details className="card" open={!quick.length}><summary style={{ cursor: 'pointer', fontWeight: 600 }}>Add any other item</summary>
        <div style={{ marginTop: 12 }}><ItemPicker catalog={catalog} onAdd={(i) => setItems([...items, i])} /></div>
      </details>
      </div>
      <div className="pos-right" id="cart">
      <div className="card">
        <div className="label-caps" style={{ marginBottom: 6 }}>Bill</div>
        <ItemsTable items={items} onRemove={(idx) => setItems(items.filter((_, i) => i !== idx))} />
      </div>
      <div className="card">
        <div className="grid g2 stack">
          <Field label={lead.on ? 'Customer name' : 'Customer name (optional)'}><input value={cust.name} onChange={(e) => setCust({ ...cust, name: e.target.value })} /></Field>
          <Field label={lead.on ? 'Mobile' : 'Mobile (optional)'}><input value={cust.mobile} inputMode="numeric" onChange={(e) => setCust({ ...cust, mobile: e.target.value })} /></Field>
          <Field label="Payment mode"><select value={mode} onChange={(e) => setMode(e.target.value)}>{MODES.map((m) => <option key={m} value={m}>{m.toUpperCase()}</option>)}</select></Field>
          <Field label={`Discount (₹) · limit ${b.discount_limit_pct}%`}><input type="number" value={discount} onChange={(e) => setDiscount(e.target.value)} /></Field>
        </div>
        {b.id !== 'delume' && studio && (
          <div className="card" style={{ background: 'var(--accent-soft)', border: 0 }}>
            <label className="check-row" style={{ fontWeight: 600 }}>
              <input type="checkbox" checked={lead.on} onChange={(e) => setLead({ ...lead, on: e.target.checked })} />
              <span>Interested in a delumé shoot? Send the lead to the studio</span>
            </label>
            {lead.on && (
              <div className="grid g2 stack" style={{ marginTop: 10 }}>
                <Field label="Interested in"><select value={lead.interest} onChange={(e) => setLead({ ...lead, interest: e.target.value })}>{INTERESTS.map((i) => <option key={i}>{i}</option>)}</select></Field>
                <Field label="Note (due date, child's age…)"><input value={lead.note} onChange={(e) => setLead({ ...lead, note: e.target.value })} /></Field>
              </div>
            )}
          </div>
        )}
        <div className="row between">
          <div style={{ fontWeight: 700, letterSpacing: '-0.5px', fontSize: 28 }}>{inr(total)}</div>
          <button className="btn accent" onClick={checkout} disabled={busy || !items.length}>{busy ? 'Saving…' : 'Take payment & close'}</button>
        </div>
      </div>
      </div>
      </div>
      {items.length > 0 && (
        <div className="cart-bar">
          <span><strong>{items.reduce((n, i) => n + Number(i.qty), 0)}</strong> items · <strong>{inr(total)}</strong></span>
          <button className="btn" onClick={() => document.getElementById('cart')?.scrollIntoView({ behavior: 'smooth' })}>Review & pay ↓</button>
        </div>
      )}
    </div>
  )
}

function SaleDone({ done, b, onNext }) {
  const [mobile, setMobile] = useState(done.mobile || '')
  const [sent, setSent] = useState(false)
  const o = done.o
  const send = async () => { if (await sendBillWhatsApp(o, b, mobile)) setSent(true) }
  return (
    <div style={{ maxWidth: 520, margin: '20px auto' }}>
      <div className="card" style={{ textAlign: 'center', padding: 26 }}>
        <div className="label-caps">{b.name} · sale complete</div>
        <div style={{ fontWeight: 700, letterSpacing: '-0.5px', fontSize: 40, margin: '8px 0' }}>{inr(o.total)}</div>
        <div className="muted">{o.order_no} · paid by {(o.payments?.[0]?.mode || '').toUpperCase()}{done.lead ? ' · lead sent to delumé' : ''}</div>
        <div style={{ textAlign: 'left', marginTop: 18 }}>
          <Field label="Customer WhatsApp number"><input value={mobile} inputMode="numeric" onChange={(e) => setMobile(e.target.value)} placeholder="10-digit mobile" /></Field>
        </div>
        <button className="btn accent block" onClick={send} disabled={!mobile} style={{ padding: 13, fontSize: 16 }}>{sent ? 'Sent ✓ — send again' : 'Send bill on WhatsApp'}</button>
        <div className="row" style={{ marginTop: 10 }}>
          <a className="btn ghost" style={{ flex: 1, justifyContent: 'center' }} href={'/print/' + o.id + '?type=invoice'} target="_blank">Print bill</a>
          <button className="btn" style={{ flex: 1, justifyContent: 'center' }} onClick={onNext}>Next sale →</button>
        </div>
      </div>
    </div>
  )
}
