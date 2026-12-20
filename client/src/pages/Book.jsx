import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function fmtDate(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export default function Book({ business }) {
  const [services, setServices] = useState([]);
  const [staff, setStaff] = useState([]);
  const [service, setService] = useState(null);
  const [member, setMember] = useState(null);
  const [date, setDate] = useState(null);
  const [slots, setSlots] = useState(null);
  const [time, setTime] = useState(null);
  const [form, setForm] = useState({ name: '', phone: '', notes: '' });
  const [done, setDone] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.services().then(setServices).catch(() => setError('Could not load the services'));
    api.staff().then(setStaff).catch(() => {});
  }, []);

  const dates = useMemo(() => {
    const n = business?.booking_window_days || 14;
    const out = [];
    const today = new Date();
    for (let i = 0; i <= n; i++) {
      const d = new Date(today);
      d.setDate(today.getDate() + i);
      out.push(d);
    }
    return out;
  }, [business]);

  useEffect(() => {
    setTime(null);
    if (service && member && date) {
      setSlots(null);
      api.slots(member.id, service.id, date).then((r) => setSlots(r.slots)).catch(() => setSlots([]));
    }
  }, [service, member, date]);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const r = await api.book({
        service_id: service.id, staff_id: member.id, date, time,
        name: form.name, phone: form.phone, notes: form.notes,
      });
      setDone(r);
    } catch (err) {
      setError(err.code === 'slot_taken' ? 'That time was just booked, please pick another one' : 'Something went wrong, please try again');
      if (service && member && date) api.slots(member.id, service.id, date).then((r) => setSlots(r.slots));
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    const waText = encodeURIComponent(`New booking: ${done.code} - ${done.service} on ${done.date} at ${done.time}`);
    return (
      <div className="card success">
        <h2>Booking confirmed ✅</h2>
        <p className="code">{done.code}</p>
        <p>Keep this booking code. You will need it to cancel or check your booking.</p>
        <table className="details">
          <tbody>
            <tr><td>Service</td><td>{done.service}</td></tr>
            <tr><td>With</td><td>{done.staff}</td></tr>
            <tr><td>Date</td><td>{done.date}</td></tr>
            <tr><td>Time</td><td>{done.time}</td></tr>
            <tr><td>Price</td><td>{done.price} EGP</td></tr>
          </tbody>
        </table>
        {business?.whatsapp && (
          <a className="btn whatsapp" target="_blank" rel="noreferrer"
             href={`https://wa.me/${business.whatsapp}?text=${waText}`}>Send the booking to the venue on WhatsApp</a>
        )}
        <a className="btn" href="#/">Book another appointment</a>
      </div>
    );
  }

  return (
    <div className="card">
      <h2>Book your appointment</h2>

      <h3>1. Choose a service</h3>
      <div className="grid">
        {services.map((s) => (
          <button key={s.id} className={`pick ${service?.id === s.id ? 'active' : ''}`}
                  onClick={() => { setService(s); setDate(null); setSlots(null); }}>
            <strong>{s.name}</strong>
            <span>{s.duration_min} min · {s.price} EGP</span>
          </button>
        ))}
      </div>

      {service && (
        <>
          <h3>2. Choose a specialist</h3>
          <div className="grid">
            {staff.map((s) => (
              <button key={s.id} className={`pick ${member?.id === s.id ? 'active' : ''}`}
                      onClick={() => { setMember(s); setDate(null); setSlots(null); }}>
                <strong>{s.name}</strong>
                <span>{s.title}</span>
              </button>
            ))}
          </div>
        </>
      )}

      {service && member && (
        <>
          <h3>3. Choose a day</h3>
          <div className="dates">
            {dates.map((d) => {
              const ds = fmtDate(d);
              return (
                <button key={ds} className={`date ${date === ds ? 'active' : ''}`} onClick={() => setDate(ds)}>
                  <span>{DAYS[d.getDay()]}</span>
                  <strong>{d.getDate()}/{d.getMonth() + 1}</strong>
                </button>
              );
            })}
          </div>
        </>
      )}

      {service && member && date && (
        <>
          <h3>4. Choose a time</h3>
          {slots === null ? <p>Loading available times…</p>
            : slots.length === 0 ? <p>No free times on this day, please try another day.</p>
            : (
              <div className="slots">
                {slots.map((t) => (
                  <button key={t} className={`slot ${time === t ? 'active' : ''}`} onClick={() => setTime(t)}>{t}</button>
                ))}
              </div>
            )}
        </>
      )}

      {time && (
        <form onSubmit={submit}>
          <h3>5. Your details</h3>
          <label>Name
            <input required minLength={2} value={form.name}
                   onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Your name" />
          </label>
          <label>Mobile number
            <input required dir="ltr" value={form.phone}
                   onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="01xxxxxxxxx" />
          </label>
          <label>Notes (optional)
            <input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          </label>
          {error && <p className="error">{error}</p>}
          <button className="btn primary" disabled={busy}>{busy ? 'Booking…' : 'Confirm booking'}</button>
        </form>
      )}
    </div>
  );
}
