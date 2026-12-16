/**
 * Public Supabase configuration.
 * During GitHub Pages deployment, `.github/workflows/deploy.yml` can populate
 * SUPABASE_URL and SUPABASE_ANON_KEY automatically from GitHub repository variables/secrets.
 * Users can also configure or update them from the app's Cloud Setup dialog.
 */
export const DEFAULT_CONFIG = {
  supabaseUrl: '',
  supabaseAnonKey: '',
  currencySymbol: '₹',
};

const STORAGE_KEY = 'route_ledger_cloud_config_v1';

/**
 * Resolve runtime Supabase configuration from baked-in defaults or saved browser settings.
 */
export function getCloudConfig() {
  const saved = readSavedConfig();
  return {
    supabaseUrl: (DEFAULT_CONFIG.supabaseUrl || saved.supabaseUrl || '').trim(),
    supabaseAnonKey: (DEFAULT_CONFIG.supabaseAnonKey || saved.supabaseAnonKey || '').trim(),
    currencySymbol: saved.currencySymbol || DEFAULT_CONFIG.currencySymbol,
  };
}

/**
 * Save Supabase project credentials locally in the browser for this URL.
 */
export function saveCloudConfig({ supabaseUrl, supabaseAnonKey, currencySymbol }) {
  if (typeof localStorage === 'undefined') return;
  const payload = {
    supabaseUrl: String(supabaseUrl || '').trim(),
    supabaseAnonKey: String(supabaseAnonKey || '').trim(),
    currencySymbol: String(currencySymbol || DEFAULT_CONFIG.currencySymbol).trim() || '₹',
  };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
}

/**
 * Clear saved Supabase configuration from browser storage.
 */
export function clearCloudConfig() {
  if (typeof localStorage === 'undefined') return;
  localStorage.removeItem(STORAGE_KEY);
}

function readSavedConfig() {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}
