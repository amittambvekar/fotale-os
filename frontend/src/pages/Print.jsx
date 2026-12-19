import { useParams, useSearchParams } from 'react-router-dom'
import { inr, fmtDate, useApi } from '../lib.jsx'

export default function PrintOrder() {
  const { id } = useParams()
  const [sp] = useSearchParams()
  const type = sp.get('type') || 'invoice'
  const [o] = useApi('/orders/' + id)
  const [s] = useApi('/settings')
  if (!o || !s) return <div className="empty">Loading…</div>
  const isQuote = type === 'quote'
  const gst = s.gst_registered && !isQuote ? o.total - o.total / (1 + s.gst_rate / 100) : 0
  return (
    <div style={{ background: 'var(--white)', minHeight: '100vh' }}>
      <div className="no-print row" style={{ justifyContent: 'center', padding: 12, background: 'var(--ivory)' }}>
        <button className="btn" onClick={() => window.print()}>Print / Save as PDF</button>
      </div>
      <div className="print">
        <div className="head">
          <div>
            <div style={{ fontFamily: 'var(--serif)', fontSize: 40, fontWeight: 600, lineHeight: 1 }}>delumé<span style={{ color: 'var(--accent)' }}>.</span></div>
            <div style={{ fontFamily: 'var(--serif)', fontStyle: 'italic', color: 'var(--stone)', marginTop: 4 }}>{s.tagline}</div>
            <div className="small muted" style={{ marginTop: 8 }}>{s.address}{s.phone ? ' · ' + s.phone : ''}{s.gst_registered && s.gstin ? <><br />GSTIN {s.gstin}</> : ''}</div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div className="label-caps">{isQuote ? 'Quotation' : s.gst_registered ? 'Tax invoice' : 'Invoice'}</div>
            <div style={{ fontFamily: 'var(--serif)', fontSize: 22 }}>{o.order_no}</div>
            <div className="small muted">{fmtDate(o.order_date)}</div>
          </div>
        </div>
        <div className="row between" style={{ marginBottom: 16 }}>
          <div><div className="label-caps">Billed to</div><strong>{o.customer_name}</strong><div className="small muted">{o.customer_mobile}</div></div>
          <div style={{ textAlign: 'right' }}>{o.event_date && <div className="small">Shoot date: {fmtDate(o.event_date)}</div>}{o.due_date && <div className="small">Delivery: {fmtDate(o.due_date)}</div>}</div>
        </div>
        <table className="t">
          <thead><tr><th>#</th><th>Item</th><th className="num">Qty</th><th className="num">Rate</th><th className="num">Amount</th></tr></thead>
          <tbody>{o.items.map((i, idx) => <tr key={idx}><td>{idx + 1}</td><td>{i.name}{i.variant ? ' — ' + i.variant : ''}{i.urgent ? ' (urgent)' : ''}</td><td className="num">{i.qty}</td><td className="num">{inr(i.price)}</td><td className="num">{inr(i.qty * i.price)}</td></tr>)}</tbody>
        </table>
        <div style={{ marginLeft: 'auto', maxWidth: 300, marginTop: 14 }}>
          <div className="row between small"><span>Subtotal</span><span>{inr(o.subtotal)}</span></div>
          {o.discount > 0 && <div className="row between small"><span>Discount</span><span>− {inr(o.discount)}</span></div>}
          {gst > 0 && <>
            <div className="row between small muted"><span>Taxable value</span><span>{inr(o.total - gst)}</span></div>
            <div className="row between small muted"><span>CGST {s.gst_rate / 2}%</span><span>{inr(gst / 2)}</span></div>
            <div className="row between small muted"><span>SGST {s.gst_rate / 2}%</span><span>{inr(gst / 2)}</span></div>
          </>}
          <div className="row between" style={{ fontFamily: 'var(--serif)', fontSize: 22, borderTop: '1px solid var(--line)', paddingTop: 8, marginTop: 6 }}><span>Total</span><span>{inr(o.total)}</span></div>
          {!isQuote && <>
            <div className="row between small"><span>Paid</span><span>{inr(o.paid)}</span></div>
            <div className="row between small" style={{ fontWeight: 600 }}><span>Balance</span><span>{inr(o.balance)}</span></div>
          </>}
          {isQuote && <div className="small muted" style={{ marginTop: 6 }}>Advance to confirm booking: {inr(o.total * s.advance_pct / 100)} ({s.advance_pct}%)</div>}
        </div>
        {s.upi_id && <p className="small" style={{ marginTop: 20 }}>Pay by UPI: <strong>{s.upi_id}</strong></p>}
        {o.notes && <p className="small muted">{o.notes}</p>}
        <p className="small muted" style={{ marginTop: 30, textAlign: 'center', fontFamily: 'var(--serif)', fontStyle: 'italic' }}>Thank you for letting us paint your moments in light.</p>
      </div>
    </div>
  )
}
