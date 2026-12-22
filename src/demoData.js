/**
 * Interactive Prototype / Demo Mode data and browser persistence.
 * Allows previewing all features via the live URL before connecting Supabase.
 */

import { DEFAULT_CITIES, DEFAULT_ID_TEMPLATE } from './ledger.js';

const DEMO_STORAGE_KEY = 'route_ledger_demo_store_v2';

function isoDaysAgo(referenceDate, daysAgo) {
  const d = new Date(referenceDate.getTime());
  d.setUTCDate(d.getUTCDate() - daysAgo);
  return d.toISOString().slice(0, 10);
}

/**
 * Generate realistic sample customers and recent (<4 weeks) transactions across all default cities.
 */
export function getInitialDemoData(referenceDate = new Date()) {
  const nowIso = referenceDate.toISOString();
  const cities = DEFAULT_CITIES.map((name, idx) => ({
    id: `demo-city-${idx + 1}`,
    name,
    sort_order: idx,
  }));

  const customers = [
    {
      id: 'demo-c1',
      customer_code: 'C001',
      city: 'G.Madugulu',
      name: 'Sri Sai Kirana & General',
      opening_balance: 4500,
      phone: '9848011223',
      notes: 'Main junction shop',
      created_at: nowIso,
      updated_at: nowIso,
    },
    {
      id: 'demo-c2',
      customer_code: 'C002',
      city: 'Paderu',
      name: 'Araku Valley Traders',
      opening_balance: 8200,
      phone: '9440122334',
      notes: 'Tuesday collection stop',
      created_at: nowIso,
      updated_at: nowIso,
    },
    {
      id: 'demo-c3',
      customer_code: 'C003',
      city: 'Paderu',
      name: 'Venkateswara Mart',
      opening_balance: 3000,
      phone: '9989133445',
      notes: 'Near bus stand',
      created_at: nowIso,
      updated_at: nowIso,
    },
    {
      id: 'demo-c4',
      customer_code: 'C004',
      city: 'Madugula',
      name: 'Lakshmi Narasimha Enterprises',
      opening_balance: 6000,
      phone: '9866244556',
      notes: 'Wholesale rice & oil',
      created_at: nowIso,
      updated_at: nowIso,
    },
    {
      id: 'demo-c5',
      customer_code: 'C005',
      city: 'Kothakota',
      name: 'Surya Super Bazaar',
      opening_balance: 2750,
      phone: '9701355667',
      notes: 'Morning route',
      created_at: nowIso,
      updated_at: nowIso,
    },
    {
      id: 'demo-c6',
      customer_code: 'C006',
      city: 'Chodavaram',
      name: 'Annapurna Provision Store',
      opening_balance: 5400,
      phone: '9121466778',
      notes: 'Market street',
      created_at: nowIso,
      updated_at: nowIso,
    },
    {
      id: 'demo-c7',
      customer_code: 'C007',
      city: 'Jollaput',
      name: 'Godavari Hill Agencies',
      opening_balance: 3800,
      phone: '9490577889',
      notes: 'Dam road',
      created_at: nowIso,
      updated_at: nowIso,
    },
  ];

  const transactions = [
    {
      id: 'demo-t1',
      customer_id: 'demo-c1',
      type: 'debit',
      amount: 1500,
      note: 'Cash',
      tx_date: isoDaysAgo(referenceDate, 10),
      created_at: nowIso,
    },
    {
      id: 'demo-t2',
      customer_id: 'demo-c1',
      type: 'credit',
      amount: 2000,
      note: 'Cash',
      tx_date: isoDaysAgo(referenceDate, 3),
      created_at: nowIso,
    },
    {
      id: 'demo-t3',
      customer_id: 'demo-c2',
      type: 'debit',
      amount: 2800,
      note: 'UPI',
      tx_date: isoDaysAgo(referenceDate, 7),
      created_at: nowIso,
    },
    {
      id: 'demo-t4',
      customer_id: 'demo-c2',
      type: 'credit',
      amount: 5000,
      note: 'UPI',
      tx_date: isoDaysAgo(referenceDate, 2),
      created_at: nowIso,
    },
    {
      id: 'demo-t5',
      customer_id: 'demo-c4',
      type: 'credit',
      amount: 2500,
      note: 'Card',
      tx_date: isoDaysAgo(referenceDate, 5),
      created_at: nowIso,
    },
    {
      id: 'demo-t6',
      customer_id: 'demo-c6',
      type: 'debit',
      amount: 1200,
      note: 'Cash',
      tx_date: isoDaysAgo(referenceDate, 1),
      created_at: nowIso,
    },
  ];

  return {
    cities,
    idTemplate: DEFAULT_ID_TEMPLATE,
    customers,
    transactions,
  };
}

export function loadDemoStore() {
  if (typeof localStorage === 'undefined') return getInitialDemoData();
  try {
    const raw = localStorage.getItem(DEMO_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed.customers) && Array.isArray(parsed.transactions)) {
        return {
          cities: Array.isArray(parsed.cities)
            ? parsed.cities
            : DEFAULT_CITIES.map((name, idx) => ({ id: `demo-city-${idx + 1}`, name, sort_order: idx })),
          idTemplate: parsed.idTemplate || DEFAULT_ID_TEMPLATE,
          customers: parsed.customers,
          transactions: parsed.transactions,
        };
      }
    }
  } catch {
    // ignore corrupted local storage and re-seed
  }
  const initial = getInitialDemoData();
  saveDemoStore(initial);
  return initial;
}

export function saveDemoStore(data) {
  if (typeof localStorage === 'undefined') return;
  localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(data));
}

export function resetDemoStore() {
  const fresh = getInitialDemoData();
  saveDemoStore(fresh);
  return fresh;
}
