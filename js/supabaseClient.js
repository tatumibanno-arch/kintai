// supabaseClient.js — Supabase 接続設定
//
// ★ここに自分の Supabase プロジェクトの値を貼り付けてください。
//   Supabase ダッシュボード → Project Settings → API
//     Project URL          → SUPABASE_URL
//     Project API keys: anon public → SUPABASE_ANON_KEY
//
// anon key はフロントに公開して問題ない鍵です（アクセス制御は DB の RLS で担保）。
// 値が未設定（プレースホルダのまま）の場合は、自動で「ローカルモード」
// （この端末の localStorage に保存）で動作します。アカウント不要で今すぐ試せます。
export const SUPABASE_URL = 'https://gouzeijzrpwsyavclzyv.supabase.co';
// 公開可能キー（publishable / anon）。公開して安全。シークレットキーは絶対に置かない。
export const SUPABASE_ANON_KEY = 'sb_publishable_XB7Mev0eipxIIeTn1VsGdg_XaWfGR84';

// 両方が実際の値に置き換わっていればクラウドモード。
export const CLOUD_ENABLED =
  SUPABASE_URL.startsWith('http') && SUPABASE_ANON_KEY.length > 20 &&
  !SUPABASE_URL.includes('YOUR_') && !SUPABASE_ANON_KEY.includes('YOUR_');
