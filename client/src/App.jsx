import React, { useEffect, useState } from 'react';
import Book from './pages/Book.jsx';
import Manage from './pages/Manage.jsx';
import Admin from './pages/Admin.jsx';
import Assistant from './pages/Assistant.jsx';
import { api } from './api.js';

function useHashRoute() {
  const [hash, setHash] = useState(window.location.hash || '#/');
  useEffect(() => {
    const onChange = () => setHash(window.location.hash || '#/');
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return hash;
}

export default function App() {
  const hash = useHashRoute();
  const [business, setBusiness] = useState(null);
  useEffect(() => { api.business().then(setBusiness).catch(() => {}); }, []);

  let page;
  if (hash.startsWith('#/admin')) page = <Admin />;
  else if (hash.startsWith('#/manage')) page = <Manage />;
  else page = <Book business={business} />;

  const isAdmin = hash.startsWith('#/admin');
  if (isAdmin) return <div className="app-admin"><main>{page}</main></div>;

  return (
    <div className="app">
      <header className="topbar">
        <a href="#/" className="brand">{business?.name || 'Maw3id'}</a>
        <nav>
          <a href="#/">Book</a>
          <a href="#/manage">My booking</a>
          <a href="#/admin">Admin</a>
        </nav>
      </header>
      <main>{page}</main>
      <Assistant />
      <footer className="footer">{business?.phone ? `Contact: ${business.phone}` : ''}</footer>
    </div>
  );
}
