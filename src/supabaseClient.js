/**
 * Supabase Cloud Client for Route Collection Ledger.
 * Loads @supabase/supabase-js via ESM CDN so static GitHub Pages hosting works with zero build step.
 */

const SUPABASE_ESM_URL = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';

let createClientFn = null;
let supabase = null;

async function loadSupabaseSdk() {
  if (!createClientFn) {
    const mod = await import(SUPABASE_ESM_URL);
    createClientFn = mod.createClient;
  }
  return createClientFn;
}

/**
 * Initialize or re-initialize the Supabase client with project URL and Anon Key.
 */
export async function initSupabaseClient({ supabaseUrl, supabaseAnonKey }) {
  if (!supabaseUrl || !supabaseAnonKey) {
    supabase = null;
    return null;
  }
  const createClient = await loadSupabaseSdk();
  supabase = createClient(supabaseUrl, supabaseAnonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  });
  return supabase;
}

export function getSupabaseClient() {
  return supabase;
}

export async function getCurrentSession() {
  if (!supabase) return null;
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  return data.session;
}

export async function signInWithEmail(email, password) {
  ensureClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return data;
}

export async function signUpWithEmail(email, password) {
  ensureClient();
  const { data, error } = await supabase.auth.signUp({ email, password });
  if (error) throw error;
  return data;
}

export async function signOutUser() {
  if (!supabase) return;
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}

export async function fetchAllLedgerData() {
  ensureClient();
  const [customersRes, txRes, citiesRes, settingsRes] = await Promise.all([
    supabase.from('customers').select('*').order('name', { ascending: true }),
    supabase
      .from('transactions')
      .select('*')
      .order('tx_date', { ascending: false })
      .order('created_at', { ascending: false }),
    supabase
      .from('cities')
      .select('*')
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true }),
    supabase.from('user_settings').select('customer_id_template').maybeSingle(),
  ]);

  if (customersRes.error) throw customersRes.error;
  if (txRes.error) throw txRes.error;

  return {
    customers: customersRes.data || [],
    transactions: txRes.data || [],
    cities: citiesRes.error ? null : citiesRes.data || [],
    idTemplate: settingsRes.error ? null : settingsRes.data?.customer_id_template || null,
  };
}

export async function seedUserCities(userId, cityNames = []) {
  ensureClient();
  const rows = cityNames.map((name, idx) => ({
    user_id: userId,
    name,
    sort_order: idx,
  }));
  const { data, error } = await supabase.from('cities').insert(rows).select();
  if (error) throw error;
  return data || [];
}

export async function createCityRecord({ userId, name, sortOrder = 0 }) {
  ensureClient();
  const { data, error } = await supabase
    .from('cities')
    .insert({ user_id: userId, name, sort_order: sortOrder })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function renameCityRecord(cityId, newName) {
  ensureClient();
  const { data, error } = await supabase.rpc('rename_user_city', {
    p_city_id: cityId,
    p_new_name: newName,
  });
  if (error) throw error;
  return data;
}

export async function deleteCityRecord(cityId) {
  ensureClient();
  const { error } = await supabase.from('cities').delete().eq('id', cityId);
  if (error) throw error;
}

export async function saveCustomerIdTemplate(userId, template) {
  ensureClient();
  const { data, error } = await supabase
    .from('user_settings')
    .upsert(
      {
        user_id: userId,
        customer_id_template: template,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id' },
    )
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function createCustomerRecord({
  userId,
  city,
  customerCode,
  name,
  openingBalance,
  phone,
  notes,
}) {
  ensureClient();
  const { data, error } = await supabase
    .from('customers')
    .insert({
      user_id: userId,
      city,
      ...(customerCode ? { customer_code: customerCode } : {}),
      name,
      opening_balance: openingBalance,
      phone: phone || '',
      notes: notes || '',
    })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function updateCustomerRecord(customerId, updates) {
  ensureClient();
  const payload = {};
  if (updates.name !== undefined) payload.name = updates.name;
  if (updates.city !== undefined) payload.city = updates.city;
  if (updates.customerCode !== undefined) payload.customer_code = updates.customerCode;
  if (updates.openingBalance !== undefined) payload.opening_balance = updates.openingBalance;
  if (updates.phone !== undefined) payload.phone = updates.phone;
  if (updates.notes !== undefined) payload.notes = updates.notes;

  const { data, error } = await supabase
    .from('customers')
    .update(payload)
    .eq('id', customerId)
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function deleteCustomerRecord(customerId) {
  ensureClient();
  const { error } = await supabase.from('customers').delete().eq('id', customerId);
  if (error) throw error;
}

export async function createTransactionRecord({
  userId,
  customerId,
  type,
  amount,
  note,
  txDate,
}) {
  ensureClient();
  const { data, error } = await supabase
    .from('transactions')
    .insert({
      user_id: userId,
      customer_id: customerId,
      type,
      amount,
      note: note || '',
      tx_date: txDate,
    })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function deleteTransactionRecord(transactionId) {
  ensureClient();
  const { error } = await supabase.from('transactions').delete().eq('id', transactionId);
  if (error) throw error;
}

export async function pruneOldTransactions(retentionDays = 28) {
  ensureClient();
  const { data, error } = await supabase.rpc('prune_user_old_transactions', {
    p_retention_days: retentionDays,
  });
  if (error) throw error;
  return data;
}

function ensureClient() {
  if (!supabase) {
    throw new Error('Cloud database is not configured yet.');
  }
}
