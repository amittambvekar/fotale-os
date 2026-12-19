import { useState } from 'react'
import { api, inr, fmtDate, useApi, useAuth, useBrand, NeedBrand, toast, Modal, Field, todayStr, waLink } from '../lib.jsx'

const NOTES = [500, 200, 100, 50, 20, 10]

export default function Closing() {
  return <NeedBrand what="Counter closing"><ClosingInner /></NeedBrand>
}

function ClosingInner() {
  const { user } = useAuth()
  const { current: b } = useBrand()
  const [date, setDate] = useState(todayStr())
  const [data, load] = useApi(`/closing?brand=${b.id}&date=${date}`, [b.id, date])
  const [history, loadHistory] = useApi(`/closings?brand=${b.id}`, [b.id])
  const [move, setMove] = useState(null)
  const [den, setDen] = useState({})
  const [coins, setCoins] = useState('')
  const [direct, setDirect] = useState('')
  const [upiChecked, setUpiChecked] = useState(false)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  if (!data) return <div className="empty">Loading…</div>
  const f = data.figures
  const closed = data.closing
  const fromNotes = NOTES.reduce((t, n) => t + n * (Number(den[n]) || 0), 0) + (Number(coins) || 0)
  const counted = direct !== '' ? Number(direct) : fromNotes
  const diff = Math.round((counted - f.expected_cash) * 100) / 100
  const reload = () => { load(); loadHistory() }

  const close = async () => {
    if (Math.abs(diff) >= 1 && !note) return toast(`Cash is ${diff < 0 ? 'short' : 'over'} by ${inr(Math.abs(diff))} — add a note`, true)
    if (!window.confirm(`Close ${b.name} counter for ${fmtDate(date)} with ${inr(counted)} in the drawer?`)) return
    setBusy(true)
    try {
      await api('/closing', { method: 'POST', body: { brand: b.id, date, counted_cash: counted, denominations: { ...den, coins: Number(coins) || 0 }, upi_checked: upiChecked, note } })
      toast('Counter closed'); setDen({}); setCoins(''); setDirect(''); setNote(''); setUpiChecked(false); reload()
    } catch (e) { toast(e.message, true) }
    setBusy(false)
  }
  const reopen = async () => {
    if (!window.confirm('Reopen this day? Sales and cash entries for it will be allowed again.')) return
    try { await api('/closing/' + closed.id, { method: 'DELETE' }); toast('Day reopened'); reload() } catch (e) { toast(e.message, true) }
  }
  const delMove = async (m) => { if (window.confirm('Delete this cash entry?')) { try { await api('/cash-moves/' + m.id, { method: 'DELETE' }); load() } catch (e) { toast(e.message, true) } } }
  const shareSummary = (c) => {
    const x = c || { ...f, counted_cash: counted, difference: diff, note }
    const text = [`*${b.name} — day closing ${fmtDate(x.date || date)}*`, '',
      `Opening cash: ${inr(x.opening_cash)}`, `Cash sales: ${inr(x.cash_sales)}`,
      x.cash_in ? `Cash added: ${inr(x.cash_in)}` : '', x.cash_out ? `Cash taken out: ${inr(x.cash_out)}` : '',
      x.cash_expenses ? `Cash expenses: ${inr(x.cash_expenses)}` : '',
      `Expected in drawer: ${inr(x.expected_cash)}`, `Counted: ${inr(x.counted_cash)}`,
      `*${Math.abs(x.difference) < 1 ? 'Cash matches' : (x.difference < 0 ? 'Short ' : 'Excess ') + inr(Math.abs(x.difference))}*`, '',
      `UPI: ${inr(x.upi)} · Card: ${inr(x.card)} · Bank: ${inr(x.bank)}`,
      `Total collected: ${inr(x.total_collected)} · Bills: ${x.bills_count}`,
      x.note ? `Note: ${x.note}` : '', c ? `Closed by ${c.closed_by}` : ''].filter(Boolean).join('\n')
    window.open(waLink('', text), '_blank')
  }

  const Row = ({ label, value, sign, strong, muted }) => (
    <div className="row between" style={{ padding: '7px 0', borderBottom: '1px solid var(--line)', fontWeight: strong ? 600 : 400 }}>
      <span className={muted ? 'muted' : ''}>{sign && <span className="muted" style={{ display: 'inline-block', width: 16 }}>{sign}</span>}{label}</span><span>{inr(value)}</span>
    </div>
  )

  return (
    <div>
      <div className="label-caps">{b.name}</div>
      <div className="row between">
        <h1>Day closing</h1>
        <input type="date" value={date} max={todayStr()} onChange={(e) => setDate(e.target.value)} style={{ width: 170 }} />
      </div>
      {closed && (
        <div className="card" style={{ borderColor: Math.abs(closed.difference) < 1 ? 'var(--good)' : 'var(--warn)' }}>
          <div className="row between">
            <div>
              <strong>Closed</strong> by {closed.closed_by} · {new Date(closed.closed_at).toLocaleString('en-IN')}
              <div className="small muted">Counted {inr(closed.counted_cash)} against {inr(closed.expected_cash)} expected{closed.note ? ' · ' + closed.note : ''}</div>
            </div>
            <span className={Math.abs(closed.difference) < 1 ? 'pill good' : 'pill warn'}>{Math.abs(closed.difference) < 1 ? 'Cash matched' : (closed.difference < 0 ? 'Short ' : 'Excess ') + inr(Math.abs(closed.difference))}</span>
          </div>
          <div className="row" style={{ marginTop: 10 }}>
            <button className="btn ghost sm" onClick={() => shareSummary(closed)}>Share summary on WhatsApp</button>
            {user.role === 'owner' && <button className="btn danger sm" onClick={reopen}>Reopen day</button>}
          </div>
        </div>
      )}
      <div className="grid g4" style={{ marginBottom: 14 }}>
        <div className="stat accent"><div className="label">Cash expected</div><div className="value">{inr(f.expected_cash)}</div></div>
        <div className="stat"><div className="label">UPI</div><div className="value">{inr(f.upi)}</div></div>
        <div className="stat"><div className="label">Card + bank</div><div className="value">{inr(f.card + f.bank)}</div></div>
        <div className="stat"><div className="label">Total collected</div><div className="value">{inr(f.total_collected)}</div><div className="small muted">{f.bills_count} counter bills · {f.payments_count} payments</div></div>
      </div>
      <div className="grid g2 stack">
        <div className="card">
          <div className="row between"><h3>Cash drawer</h3>{!closed && <div className="row"><button className="btn ghost sm" onClick={() => setMove({ type: 'in' })}>+ Cash in</button><button className="btn ghost sm" onClick={() => setMove({ type: 'out' })}>− Cash out</button></div>}</div>
          <Row label={`Opening cash${f.previous_close_date ? ' (closed ' + fmtDate(f.previous_close_date) + ')' : ''}`} value={f.opening_cash} />
          <Row label="Cash sales and payments" value={f.cash_sales} sign="+" />
          <Row label="Cash added (float, change)" value={f.cash_in} sign="+" />
          <Row label="Cash taken out (owner, bank)" value={f.cash_out} sign="−" />
          <Row label="Cash expenses paid" value={f.cash_expenses} sign="−" />
          <Row label="Expected in drawer" value={f.expected_cash} strong />
          {(f.moves.length > 0 || f.cash_expense_list.length > 0) && <div className="label-caps" style={{ marginTop: 12 }}>Today's cash entries</div>}
          {f.moves.map((m) => (
            <div key={m.id} className="list-item small"><div className="grow">{m.type === 'in' ? 'Cash in' : 'Cash out'} · {m.reason}<div className="muted">by {m.by}</div></div><strong>{m.type === 'in' ? '+' : '−'}{inr(m.amount)}</strong>{!closed && user.role === 'owner' && <button className="btn danger sm" onClick={() => delMove(m)}>✕</button>}</div>
          ))}
          {f.cash_expense_list.map((e) => <div key={e.id} className="list-item small"><div className="grow">Expense · {e.category}{e.note ? ' · ' + e.note : ''}</div><strong>−{inr(e.amount)}</strong></div>)}
        </div>
        {!closed ? (
          <div className="card">
            <h3>Count the cash</h3>
            <div className="table-wrap"><table className="t">
              <thead><tr><th>Note</th><th className="num">Count</th><th className="num">Amount</th></tr></thead>
              <tbody>
                {NOTES.map((n) => <tr key={n}><td>₹{n}</td><td className="num"><input type="number" min="0" value={den[n] || ''} onChange={(e) => { setDirect(''); setDen({ ...den, [n]: e.target.value }) }} style={{ width: 80, textAlign: 'right' }} /></td><td className="num">{inr(n * (Number(den[n]) || 0))}</td></tr>)}
                <tr><td>Coins</td><td className="num"><input type="number" min="0" value={coins} onChange={(e) => { setDirect(''); setCoins(e.target.value) }} placeholder="₹" style={{ width: 80, textAlign: 'right' }} /></td><td className="num">{inr(Number(coins) || 0)}</td></tr>
              </tbody>
            </table></div>
            <Field label="…or type the total counted"><input type="number" value={direct} onChange={(e) => setDirect(e.target.value)} placeholder={inr(fromNotes)} /></Field>
            <div className="row between" style={{ padding: '10px 0', borderTop: '1px solid var(--line)' }}>
              <span>Counted <strong>{inr(counted)}</strong></span>
              <span className={Math.abs(diff) < 1 ? 'pill good' : diff < 0 ? 'pill bad' : 'pill warn'}>{Math.abs(diff) < 1 ? 'Matches' : (diff < 0 ? 'Short ' : 'Excess ') + inr(Math.abs(diff))}</span>
            </div>
            <label className="row small" style={{ marginBottom: 10 }}><input type="checkbox" checked={upiChecked} onChange={(e) => setUpiChecked(e.target.checked)} /> UPI {inr(f.upi)} checked against the UPI app</label>
            <Field label={Math.abs(diff) >= 1 ? 'Note (required: explain the difference)' : 'Note (optional)'}><input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
            <div className="row">
              <button className="btn" onClick={close} disabled={busy}>{busy ? 'Closing…' : 'Close counter'}</button>
              <button className="btn ghost" onClick={() => shareSummary(null)}>Preview on WhatsApp</button>
            </div>
            <p className="small muted">After closing, no more sales or cash entries can be added for this day. The counted cash becomes tomorrow's opening cash.</p>
          </div>
        ) : (
          <div className="card">
            <h3>Counted cash</h3>
            {Object.entries(closed.denominations || {}).filter(([, v]) => Number(v) > 0).map(([k, v]) => <div key={k} className="list-item small"><div className="grow">{k === 'coins' ? 'Coins' : `₹${k} × ${v}`}</div><span>{inr(k === 'coins' ? v : Number(k) * Number(v))}</span></div>)}
            <div className="row between" style={{ paddingTop: 8, fontWeight: 600 }}><span>Total</span><span>{inr(closed.counted_cash)}</span></div>
            <p className="small muted">UPI {closed.upi_checked ? 'checked ✓' : 'not checked'}</p>
          </div>
        )}
      </div>
      <div className="card">
        <h3>Recent closings</h3>
        {!history ? <div className="empty">Loading…</div> : history.length === 0 ? <div className="empty">No days closed yet</div> : (
          <div className="table-wrap"><table className="t">
            <thead><tr><th>Date</th><th className="num">Cash expected</th><th className="num">Counted</th><th className="num">Difference</th><th className="num hide-sm">UPI</th><th className="num hide-sm">Total collected</th><th className="hide-sm">Closed by</th></tr></thead>
            <tbody>{history.map((c) => (
              <tr key={c.id} style={{ cursor: 'pointer' }} onClick={() => setDate(c.date)}>
                <td>{fmtDate(c.date)}</td><td className="num">{inr(c.expected_cash)}</td><td className="num">{inr(c.counted_cash)}</td>
                <td className="num" style={{ color: Math.abs(c.difference) < 1 ? 'var(--good)' : 'var(--bad)' }}>{Math.abs(c.difference) < 1 ? '✓' : inr(c.difference)}</td>
                <td className="num hide-sm">{inr(c.upi)}</td><td className="num hide-sm">{inr(c.total_collected)}</td><td className="hide-sm small">{c.closed_by}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </div>
      {move && <CashMoveModal type={move.type} brand={b} date={date} onClose={() => setMove(null)} onDone={() => { setMove(null); load() }} />}
    </div>
  )
}

function CashMoveModal({ type, brand, date, onClose, onDone }) {
  const reasons = type === 'in' ? ['Opening float', 'Change added', 'Other'] : ['Handed to owner', 'Deposited in bank', 'Change given to other counter', 'Other']
  const [f, setF] = useState({ amount: '', reason: reasons[0], other: '' })
  const save = async () => {
    const reason = f.reason === 'Other' ? f.other : f.reason
    try { await api('/cash-moves', { method: 'POST', body: { brand: brand.id, date, type, amount: Number(f.amount), reason } }); toast('Saved'); onDone() } catch (e) { toast(e.message, true) }
  }
  return (
    <Modal title={type === 'in' ? 'Cash added to drawer' : 'Cash taken out of drawer'} onClose={onClose}>
      <div className="grid g2">
        <Field label="Amount (₹)"><input type="number" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} autoFocus /></Field>
        <Field label="Reason"><select value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })}>{reasons.map((r) => <option key={r}>{r}</option>)}</select></Field>
      </div>
      {f.reason === 'Other' && <Field label="Describe"><input value={f.other} onChange={(e) => setF({ ...f, other: e.target.value })} /></Field>}
      <p className="small muted">For cash spent on an expense (tea, courier, repairs), add it in Expenses with mode Cash — it's included here automatically.</p>
      <button className="btn block" onClick={save}>Save</button>
    </Modal>
  )
}
