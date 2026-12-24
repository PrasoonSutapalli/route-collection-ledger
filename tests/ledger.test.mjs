import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CITIES,
  RETENTION_DAYS,
  buildExcelSheetsData,
  buildWeeklyExcelSheetData,
  computeCitySummaries,
  computeCustomerLedger,
  computeRetentionRollup,
  exportLedgerToCsv,
  exportLedgerToExcelXml,
  exportWeeklyToCsv,
  filterAndSortCustomers,
  formatMoney,
  generateNextCustomerId,
  getRetentionCutoffDate,
  getWeekRange,
  validateCityName,
  validateCityRemoval,
  validateCustomerId,
  validateCustomerIdTemplate,
  validateCustomerInput,
  validateTransactionInput,
} from '../src/ledger.js';
import { getInitialDemoData } from '../src/demoData.js';

test('includes all 6 required collection cities in order', () => {
  assert.deepEqual(CITIES, [
    'G.Madugulu',
    'Paderu',
    'Madugula',
    'Kothakota',
    'Chodavaram',
    'Jollaput',
  ]);
});

test('computes updated balance = opening + debit - credit accurately', () => {
  const customer = {
    id: 'c1',
    city: 'Paderu',
    name: 'Raju General Store',
    opening_balance: 5000.5,
  };
  const transactions = [
    { id: 't1', customer_id: 'c1', type: 'debit', amount: 1200.25, tx_date: '2026-12-10' },
    { id: 't2', customer_id: 'c1', type: 'credit', amount: 3000.75, tx_date: '2026-12-11' },
    { id: 't3', customer_id: 'c1', type: 'credit', amount: 500, tx_date: '2026-12-12' },
    { id: 't4', customer_id: 'other', type: 'debit', amount: 9999, tx_date: '2026-12-12' },
  ];

  const ledger = computeCustomerLedger(customer, transactions);
  assert.equal(ledger.openingBalance, 5000.5);
  assert.equal(ledger.debitTotal, 1200.25);
  assert.equal(ledger.creditTotal, 3500.75);
  assert.equal(ledger.currentBalance, 2700);
  assert.equal(ledger.transactions.length, 3);
  assert.equal(ledger.transactions[0].id, 't3');
});

test('computes city summaries and overall totals across all 6 cities', () => {
  const c1 = computeCustomerLedger(
    { id: '1', city: 'G.Madugulu', name: 'A', opening_balance: 1000 },
    [{ id: 't1', customer_id: '1', type: 'credit', amount: 400, tx_date: '2026-12-16' }],
  );
  const c2 = computeCustomerLedger(
    { id: '2', city: 'Chodavaram', name: 'B', opening_balance: 2000 },
    [{ id: 't2', customer_id: '2', type: 'debit', amount: 500, tx_date: '2026-12-16' }],
  );

  const summary = computeCitySummaries([c1, c2]);
  assert.equal(summary.all.customerCount, 2);
  assert.equal(summary.all.openingTotal, 3000);
  assert.equal(summary.all.debitTotal, 500);
  assert.equal(summary.all.creditTotal, 400);
  assert.equal(summary.all.balanceTotal, 3100);
  assert.equal(summary.byCity['G.Madugulu'].balanceTotal, 600);
  assert.equal(summary.byCity['Chodavaram'].balanceTotal, 2500);
  assert.equal(summary.byCity['Jollaput'].customerCount, 0);
  assert.equal(summary.byCity['Madugula'].customerCount, 0);
});

test('validates customer input and prevents duplicate names in same city', () => {
  const existing = [
    { id: '1', city: 'Kothakota', name: 'Lakshmi Traders' },
  ];

  const dup = validateCustomerInput(
    { name: '  lakshmi traders ', city: 'Kothakota', openingBalance: 100 },
    existing,
  );
  assert.equal(dup.valid, false);

  // Same name in a different city is allowed
  const diffCity = validateCustomerInput(
    { name: 'Lakshmi Traders', city: 'Madugula', openingBalance: 100 },
    existing,
  );
  assert.equal(diffCity.valid, true);

  // Renaming same customer ignoring its own ID is allowed
  const selfEdit = validateCustomerInput(
    { name: 'Lakshmi Traders', city: 'Kothakota', openingBalance: 250 },
    existing,
    '1',
  );
  assert.equal(selfEdit.valid, true);
  assert.equal(selfEdit.data.openingBalance, 250);
});

test('validates debit and credit transactions', () => {
  assert.equal(
    validateTransactionInput({ type: 'credit', amount: 0, txDate: '2026-12-16' }).valid,
    false,
  );
  assert.equal(
    validateTransactionInput({ type: 'invalid', amount: 100, txDate: '2026-12-16' }).valid,
    false,
  );
  const ok = validateTransactionInput({
    type: 'debit',
    amount: '450.5',
    txDate: '2026-12-16',
  });
  assert.equal(ok.valid, true);
  assert.equal(ok.data.amount, 450.5);
});

test('filters by city and query and sorts by balance', () => {
  const list = [
    computeCustomerLedger({ id: '1', city: 'Paderu', name: 'Alpha', opening_balance: 500 }, []),
    computeCustomerLedger({ id: '2', city: 'Paderu', name: 'Beta', opening_balance: 1500 }, []),
    computeCustomerLedger({ id: '3', city: 'Madugula', name: 'Gamma', opening_balance: 9000 }, []),
  ];

  const paderuSorted = filterAndSortCustomers(list, {
    city: 'Paderu',
    sortBy: 'balance_desc',
  });
  assert.deepEqual(
    paderuSorted.map((c) => c.name),
    ['Beta', 'Alpha'],
  );

  const searched = filterAndSortCustomers(list, { query: 'gam' });
  assert.deepEqual(
    searched.map((c) => c.name),
    ['Gamma'],
  );
});

test('exports CSV and multi-sheet Excel data cleanly', () => {
  const c1 = computeCustomerLedger(
    {
      id: '1',
      city: 'Madugula',
      name: 'Surya, Store',
      opening_balance: 1000,
      phone: '9999999999',
      notes: 'Main road',
    },
    [{ id: 't1', customer_id: '1', type: 'credit', amount: 250, note: 'Cash', tx_date: '2026-12-16' }],
  );

  const csv = exportLedgerToCsv([c1]);
  assert.match(csv, /^Customer ID,City,Customer Name,Opening Balance,Total Debit,Total Credit,Updated Balance/);
  assert.match(csv, /"Surya, Store"/);
  assert.match(csv, /750\.00/);

  const sheets = buildExcelSheetsData([c1]);
  assert.equal(sheets['Customer Balances'].length, 3); // header + 1 customer + TOTAL row
  assert.equal(sheets['Customer Balances'][2][6], 750);
  assert.equal(sheets['City Summary'].length, 8); // header + 6 cities + GRAND TOTAL
  assert.equal(sheets['Transactions'].length, 2); // header + 1 transaction

  const xml = exportLedgerToExcelXml([c1]);
  assert.match(xml, /Worksheet ss:Name="Customer Balances"/);
  assert.match(xml, /Worksheet ss:Name="City Summary"/);
  assert.match(xml, /Worksheet ss:Name="Transactions"/);
});

test('formats negative and positive INR balances cleanly', () => {
  assert.equal(formatMoney(1250, '₹'), '₹1,250.00');
  assert.equal(formatMoney(-250, '₹'), '-₹250.00');
});

test('computes 4-week cutoff date and preserves updated balance when rolling up expired transactions', () => {
  assert.equal(RETENTION_DAYS, 28);
  const cutoff = getRetentionCutoffDate('2026-12-16', 28);
  assert.equal(cutoff, '2026-11-18');

  const customer = {
    id: 'c1',
    city: 'Paderu',
    name: 'Araku Traders',
    opening_balance: 1000,
  };
  const transactions = [
    // Older than 4 weeks (< 2026-11-18) -> should roll into opening_balance (+500 - 200 = +300)
    { id: 'old1', customer_id: 'c1', type: 'debit', amount: 500, tx_date: '2026-11-10' },
    { id: 'old2', customer_id: 'c1', type: 'credit', amount: 200, tx_date: '2026-11-17' },
    // Within 4 weeks (>= 2026-11-18) -> should be retained
    { id: 'new1', customer_id: 'c1', type: 'credit', amount: 300, tx_date: '2026-11-18' },
    { id: 'new2', customer_id: 'c1', type: 'debit', amount: 150, tx_date: '2026-12-16' },
  ];

  const before = computeCustomerLedger(customer, transactions);
  const rollup = computeRetentionRollup(customer, transactions, cutoff);

  assert.equal(rollup.expiredCount, 2);
  assert.equal(rollup.newOpeningBalance, 1300);
  assert.deepEqual(
    rollup.retainedTransactions.map((t) => t.id),
    ['new1', 'new2'],
  );

  const after = computeCustomerLedger(
    { ...customer, opening_balance: rollup.newOpeningBalance },
    rollup.retainedTransactions,
  );
  // Updated balance before and after 4-week cleanup must be identical
  assert.equal(after.currentBalance, before.currentBalance);
  assert.equal(after.currentBalance, 1150);
});

test('demo data seeds all 6 cities with recent transactions within 4 weeks', () => {
  const ref = new Date('2026-12-16T12:00:00Z');
  const demo = getInitialDemoData(ref);
  const seededCities = new Set(demo.customers.map((c) => c.city));
  for (const city of CITIES) {
    assert.equal(seededCities.has(city), true);
  }
  const cutoff = getRetentionCutoffDate(ref, RETENTION_DAYS);
  for (const tx of demo.transactions) {
    assert.equal(tx.tx_date >= cutoff, true);
  }
});

test('computes 7-day week ranges and single-sheet all-cities weekly Excel & CSV export', () => {
  // Monday 2026-12-21
  assert.deepEqual(getWeekRange('last7', '2026-12-21'), {
    startDate: '2026-12-15',
    endDate: '2026-12-21',
  });
  assert.deepEqual(getWeekRange('thisWeek', '2026-12-21'), {
    startDate: '2026-12-21',
    endDate: '2026-12-27',
  });
  assert.deepEqual(getWeekRange('lastWeek', '2026-12-21'), {
    startDate: '2026-12-14',
    endDate: '2026-12-20',
  });

  const cPaderu = computeCustomerLedger(
    { id: 'c1', city: 'Paderu', name: 'Hill Mart', opening_balance: 1000, phone: '9000000001' },
    [
      // Before week (< 2026-12-15): +500 debit, -200 credit -> Week Opening = 1300
      { id: 't1', customer_id: 'c1', type: 'debit', amount: 500, note: 'Cash', tx_date: '2026-12-10' },
      { id: 't2', customer_id: 'c1', type: 'credit', amount: 200, note: 'Cash', tx_date: '2026-12-12' },
      // Inside week (2026-12-15..2026-12-21): +300 debit, -400 UPI credit -> Closing = 1200
      { id: 't3', customer_id: 'c1', type: 'debit', amount: 300, note: 'Cash', tx_date: '2026-12-16' },
      { id: 't4', customer_id: 'c1', type: 'credit', amount: 400, note: 'UPI', tx_date: '2026-12-20' },
    ],
  );
  const cJollaput = computeCustomerLedger(
    { id: 'c2', city: 'Jollaput', name: 'Dam Store', opening_balance: 2000 },
    [
      { id: 't5', customer_id: 'c2', type: 'credit', amount: 500, note: 'Card', tx_date: '2026-12-18' },
    ],
  );

  const sheets = buildWeeklyExcelSheetData([cPaderu, cJollaput], {
    startDate: '2026-12-15',
    endDate: '2026-12-21',
  });

  // Single sheet containing all cities
  assert.deepEqual(Object.keys(sheets), ['Weekly Report']);
  const rows = sheets['Weekly Report'];

  const paderuSummary = rows.find((r) => r[0] === 'Paderu');
  assert.deepEqual(paderuSummary, ['Paderu', 1, 1300, 300, 400, 1200, 0, 400, 0]);

  const jollaputSummary = rows.find((r) => r[0] === 'Jollaput');
  assert.deepEqual(jollaputSummary, ['Jollaput', 1, 2000, 0, 500, 1500, 0, 0, 500]);

  const grandSummary = rows.find((r) => r[0] === 'GRAND TOTAL (ALL CITIES)');
  assert.deepEqual(grandSummary, ['GRAND TOTAL (ALL CITIES)', 2, 3300, 300, 900, 2700, 0, 400, 500]);

  const csv = exportWeeklyToCsv([cPaderu, cJollaput], {
    startDate: '2026-12-15',
    endDate: '2026-12-21',
  });
  assert.match(csv, /Route Collection Weekly Report \(All Cities\)/);
  assert.match(csv, /Jollaput,.*,Dam Store/);
  assert.match(csv, /GRAND TOTAL,.*,2 Customer\(s\)/);
});

test('validates city creation and renaming cleanly', () => {
  const cities = [
    { id: '1', name: 'Paderu' },
    { id: '2', name: 'Jollaput' },
  ];
  assert.equal(validateCityName('', cities).valid, false);
  assert.equal(validateCityName('paderu', cities).valid, false);
  assert.equal(validateCityName('Anakapalle', cities).valid, true);
  assert.equal(validateCityName('Paderu Town', cities, '1').valid, true);
  assert.equal(validateCityName('jollaput', cities, '1').valid, false);
});

test('enforces 4-char customer ID rules and generates IDs from user template', () => {
  // Valid IDs: 1st = Letter, 2nd = Alphanumeric, 3rd & 4th = Digits
  assert.equal(validateCustomerId('A101', []).valid, true);
  assert.equal(validateCustomerId('ab12', []).code, 'AB12');
  // Invalid IDs
  assert.equal(validateCustomerId('1A01', []).valid, false); // 1st not letter
  assert.equal(validateCustomerId('A-01', []).valid, false); // 2nd not alphanumeric
  assert.equal(validateCustomerId('AA1B', []).valid, false); // 4th not digit
  assert.equal(validateCustomerId('A12', []).valid, false); // length != 4

  // Duplicate check
  assert.equal(
    validateCustomerId('C001', [{ id: '1', name: 'Shop A', customer_code: 'C001' }]).valid,
    false,
  );

  // Template validation
  assert.equal(validateCustomerIdTemplate('C0##').valid, true);
  assert.equal(validateCustomerIdTemplate('#0##').valid, true);
  assert.equal(validateCustomerIdTemplate('10##').valid, false);
  assert.equal(validateCustomerIdTemplate('C0#A').valid, false);

  // Auto-generation from templates
  const existing = [
    { id: '1', customer_code: 'C001' },
    { id: '2', customer_code: 'C002' },
    { id: '3', customer_code: 'P001' },
  ];
  assert.equal(generateNextCustomerId('C0##', 'Paderu', existing), 'C003');
  assert.equal(generateNextCustomerId('#0##', 'Paderu', existing), 'P002');
  assert.equal(generateNextCustomerId('AB##', 'Madugula', existing), 'AB01');
});

test('sorts customers by customer_id with missing IDs placed last', () => {
  const list = [
    computeCustomerLedger({ id: '1', city: 'Paderu', customer_code: 'P002', name: 'Zed', opening_balance: 100 }, []),
    computeCustomerLedger({ id: '2', city: 'Paderu', customer_code: '', name: 'No ID', opening_balance: 100 }, []),
    computeCustomerLedger({ id: '3', city: 'Paderu', customer_code: 'C010', name: 'Ten', opening_balance: 100 }, []),
    computeCustomerLedger({ id: '4', city: 'Paderu', customer_code: 'C002', name: 'Two', opening_balance: 100 }, []),
  ];

  const sorted = filterAndSortCustomers(list, { sortBy: 'customer_id' });
  assert.deepEqual(
    sorted.map((c) => c.name),
    ['Two', 'Ten', 'Zed', 'No ID'],
  );
});

test('validates city removal against last city and assigned customers', () => {
  const cities = [
    { id: '1', name: 'Paderu' },
    { id: '2', name: 'Jollaput' },
  ];
  const customers = [{ id: 'c1', city: 'Paderu', name: 'Hill Mart' }];

  assert.equal(validateCityRemoval('Paderu', cities, customers).valid, false);
  assert.equal(validateCityRemoval('Jollaput', cities, customers).valid, true);
  assert.equal(validateCityRemoval('Paderu', [{ id: '1', name: 'Paderu' }], []).valid, false);
});

test('exports weekly Excel and CSV rows sorted by Customer ID across all cities', () => {
  const c1 = computeCustomerLedger(
    { id: '1', city: 'Paderu', customer_code: 'C010', name: 'Alpha Store', opening_balance: 500 },
    [],
  );
  const c2 = computeCustomerLedger(
    { id: '2', city: 'G.Madugulu', customer_code: 'C002', name: 'Zeta Store', opening_balance: 700 },
    [],
  );
  const c3 = computeCustomerLedger(
    { id: '3', city: 'Madugula', customer_code: '', name: 'Beta Store', opening_balance: 300 },
    [],
  );

  const sheets = buildWeeklyExcelSheetData([c1, c2, c3], {
    startDate: '2026-12-15',
    endDate: '2026-12-21',
  });
  const rows = sheets['Weekly Report'];
  const customerRows = rows.filter(
    (r) => ['Paderu', 'G.Madugulu', 'Madugula'].includes(r[0]) && r.length === 11,
  );
  assert.deepEqual(
    customerRows.map((r) => [r[1], r[2], r[0]]),
    [
      ['C002', 'Zeta Store', 'G.Madugulu'],
      ['C010', 'Alpha Store', 'Paderu'],
      ['', 'Beta Store', 'Madugula'],
    ],
  );
});

test('exports custom city selection (single or multiple) and thisMonth date span', () => {
  assert.deepEqual(getWeekRange('thisMonth', '2026-12-24'), {
    startDate: '2026-12-01',
    endDate: '2026-12-24',
  });

  const cPaderu = computeCustomerLedger(
    { id: '1', city: 'Paderu', customer_code: 'P001', name: 'Hill Mart', opening_balance: 1000 },
    [{ id: 't1', customer_id: '1', type: 'credit', amount: 200, note: 'Cash', tx_date: '2026-12-20' }],
  );
  const cMadugula = computeCustomerLedger(
    { id: '2', city: 'Madugula', customer_code: 'M001', name: 'Valley Store', opening_balance: 500 },
    [{ id: 't2', customer_id: '2', type: 'debit', amount: 100, note: 'Cash', tx_date: '2026-12-20' }],
  );
  const cJollaput = computeCustomerLedger(
    { id: '3', city: 'Jollaput', customer_code: 'J001', name: 'Dam Store', opening_balance: 900 },
    [{ id: 't3', customer_id: '3', type: 'credit', amount: 300, note: 'UPI', tx_date: '2026-12-20' }],
  );

  const sheets = buildWeeklyExcelSheetData(
    [cPaderu, cMadugula, cJollaput],
    { startDate: '2026-12-01', endDate: '2026-12-24' },
    ['Paderu', 'Jollaput'],
    { includeAllCustomerCities: false },
  );
  const rows = sheets['Weekly Report'];

  assert.equal(rows[0][0], 'Route Collection Weekly Report (Paderu, Jollaput)');
  assert.equal(rows.some((r) => r[0] === 'Madugula'), false);
  assert.equal(rows.some((r) => r[1] === 'Madugula'), false);
  assert.deepEqual(
    rows.find((r) => r[0] === 'GRAND TOTAL (ALL CITIES)'),
    ['GRAND TOTAL (ALL CITIES)', 2, 1900, 0, 500, 1400, 200, 300, 0],
  );
});
