import React, { useState } from 'react';
import { api } from '../api.js';

const STATUS_EN = {
  pending: 'Awaiting confirmation',
  confirmed: 'Confirmed',
  completed: 'Completed',
  cancelled: 'Cancelled',
  no_show: 'No-show',
};

export default function Manage() {
  const [code, setCode] = useState('');
  const [phone, setPhone] = useState('');
  const [booking, setBooking] = useState(null);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  async function lookup(e) {
    e.preventDefault();
    setError(''); setMsg(''); setBooking(null);
    try {
      setBooking(await api.lookup(code, phone));
    } catch {
      setError('No booking matches that code and mobile number');
    }
  }

  async function cancel() {
    setError(''); setMsg('');
    try {
      await api.cancel(code, phone);
      setMsg('Booking cancelled');
      setBooking(await api.lookup(code, phone));
    } catch (err) {
      setError(err.code === 'past_booking' ? 'A past booking cannot be cancelled' : 'Something went wrong, please try again');
    }
  }

  return (
    <div className="card">
      <h2>Manage my booking</h2>
      <form onSubmit={lookup}>
        <label>Booking code
          <input required dir="ltr" value={code} onChange={(e) => setCode(e.target.value)} placeholder="MW-XXXXXX" />
        </label>
        <label>Mobile number
          <input required dir="ltr" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="01xxxxxxxxx" />
        </label>
        <button className="btn primary">Check booking</button>
      </form>
      {error && <p className="error">{error}</p>}
      {msg && <p className="ok">{msg}</p>}
      {booking && (
        <div className="result">
          <table className="details">
            <tbody>
              <tr><td>Status</td><td>{STATUS_EN[booking.status] || booking.status}</td></tr>
              <tr><td>Service</td><td>{booking.service}</td></tr>
              <tr><td>With</td><td>{booking.staff}</td></tr>
              <tr><td>Date</td><td>{booking.date}</td></tr>
              <tr><td>Time</td><td>{booking.time}</td></tr>
              <tr><td>Name</td><td>{booking.customer_name}</td></tr>
            </tbody>
          </table>
          {['pending', 'confirmed'].includes(booking.status) && (
            <button className="btn danger" onClick={cancel}>Cancel booking</button>
          )}
        </div>
      )}
    </div>
  );
}
