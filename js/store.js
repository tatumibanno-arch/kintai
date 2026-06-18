// store.js — バックエンド選択（Supabase 設定済みならクラウド、未設定ならローカル）
import { CLOUD_ENABLED, SUPABASE_URL, SUPABASE_ANON_KEY } from './supabaseClient.js';
import { createLocalBackend } from './local-store.js';

let _backend = createLocalBackend(); // 既定はローカル
let _mode = 'local';
let _initialized = false;

export function getBackend() { return _backend; }
export function getMode() { return _mode; }

// アプリ起動時に一度だけ呼ぶ。クラウド有効時に Supabase クライアントを動的 import。
export async function initStore() {
  if (_initialized) return { mode: _mode };
  if (CLOUD_ENABLED) {
    try {
      const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('CDN timeout')), ms))]);
      const { createClient } = await withTimeout(import('https://esm.sh/@supabase/supabase-js@2'), 10000);
      const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
        auth: { persistSession: true, autoRefreshToken: true },
      });
      const { createCloudBackend } = await import('./cloud-store.js');
      _backend = createCloudBackend(supabase);
      _mode = 'cloud';
    } catch (e) {
      console.error('Supabase 初期化に失敗。ローカルモードで継続します。', e);
      _mode = 'local';
    }
  }
  _initialized = true;
  return { mode: _mode };
}
