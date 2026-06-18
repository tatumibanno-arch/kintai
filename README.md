# 勤怠表システム

出退勤を入力・整理し、**16日始まり〜翌月15日締め**で労働時間を自動集計するWebアプリです。
従業員が打刻／手入力し、**総務が確認・修正・承認**できます。ビルド不要・完全無料で運用できます。

## 2つの動作モード

| モード | 保存先 | 共有 | 使いどころ |
|--------|--------|------|------------|
| **ローカルモード**（既定） | この端末のブラウザ | × | すぐ試す・1人で使う。設定不要。 |
| **クラウドモード** | Supabase（無料枠） | ○ | 総務と共有・複数人。`supabaseClient.js` に接続情報を入れると自動で有効。 |

`js/supabaseClient.js` の URL/anon key が未設定ならローカル、設定済みならクラウドで動きます。

---

## すぐ使う（ローカルモード）

ES モジュールを使うため `file://` では動きません。簡易サーバで開いてください。

```bash
# このフォルダで
python -m http.server 8000
#   → ブラウザで http://localhost:8000 を開く
# （Node 派なら）  npx --yes serve .
```

最初に登録した人が自動で「総務（管理者）」になります。

---

## クラウド共有のセットアップ（Supabase ＋ GitHub Pages）

### A. Supabase（無料）

1. https://supabase.com でプロジェクトを作成（無料枠）。
2. **SQL Editor** で次の順に実行：`sql/schema.sql` → `sql/rls.sql` → `sql/seed.sql`。
3. **Authentication → Providers → Email** を有効化。
   - 手軽にするなら **「Confirm email」をオフ**（確認メールなしで即ログイン可）。
4. **Project Settings → API** で次を控える：
   - `Project URL` と `anon public` キー。
5. `js/supabaseClient.js` を開き、`SUPABASE_URL` と `SUPABASE_ANON_KEY` を貼り付け。
   - ※ anon key はフロントに公開してよい鍵です（アクセス制御は DB の RLS で担保）。
6. アプリでサインアップ後、`sql/seed.sql` 末尾の手順で**自分を管理者(admin)に昇格**。

### B. GitHub Pages（無料ホスティング）

1. GitHub で**公開リポジトリ**を作成し、このフォルダ一式を push。
   - anon key は公開して問題ないため公開リポジトリで OK。
2. **Settings → Pages** で「Deploy from a branch」→ `main` / `(root)` を選択。
3. 数十秒後に `https://<ユーザー名>.github.io/<リポジトリ名>/` で公開。
4. Supabase の **Authentication → URL Configuration** に、上記 Pages の URL を
   **Site URL / Redirect URLs** として登録。

これで、URL を共有するだけで従業員が各自ログインして利用、総務が確認・承認できます。

---

## 使い方

- **打刻**：トップの「出勤」「退勤」ボタンで現在時刻を記録（今日の行に入ります）。
- **手入力・修正**：表の各セル（区分・出勤・退勤・休憩・備考）を直接編集。自動保存されます。
- **平日を定時で一括入力**：土日祝を除く空欄を所定時刻で一括入力。
- **月度の切替**：ヘッダの ◀ ▶／「今月度」。表示は「YYYY年M月度」（締め月基準）。
- **提出**：本人が「この月度を提出」。総務が確認後に承認するとロック（本人編集不可）。
- **総務（全員）タブ**：全従業員の月次サマリ → 「開く」で確認・修正・**承認／差戻し／再開**・**修正履歴**。
- **出力**：CSV出力（Excelで開ける／給与計算用）、印刷（ブラウザの「PDFに保存」でPDF化）。
- **設定タブ**：氏名の変更、総務は会社設定（所定労働・始終業・休憩・深夜帯・残業上限）。

---

## 集計仕様（要点）

- **締め期間**：16日〜翌月15日。例）5/16〜6/15＝「6月度」。
- **実労働** = 退勤 − 出勤 − 休憩（退勤<出勤は翌日跨ぎとして +24h）。
- **残業** = 実労働 − 所定（既定8h）。うち**法定外残業**＝8h/日 超。
- **深夜労働** = 22:00〜翌5:00 に重なる労働時間。
- **休日労働** = 休日区分の日の労働。
- **アラート**：打刻漏れ・退勤<出勤・休憩不足・月残業上限（36協定）超過。
- ※時間集計まで（割増賃金の金額計算は対象外）。

---

## ファイル構成

```
index.html              入口
css/styles.css          スタイル（印刷レイアウト含む）
js/
  config.js             既定設定・勤務区分・日本の祝日判定
  period.js             16-15締め期間の計算
  calc.js               労働時間・残業・深夜の計算
  supabaseClient.js     ★接続情報（URL/anon key）を記入
  store.js              バックエンド切替（ローカル／クラウド）
  local-store.js        ローカルモード（localStorage）
  cloud-store.js        クラウドモード（Supabase）
  auth.js / attendance.js  公開API
  ui-common.js          画面共通ヘルパー
  ui-employee.js        個人入力画面＋日次テーブル部品
  ui-admin.js           総務（全員）画面
  export.js             CSV／印刷
  app.js                起動・ルーティング
sql/
  schema.sql / rls.sql / seed.sql   Supabase 用
test/logic.test.mjs     コアロジックの検証
仕様書.md               仕様書
```

---

## テスト

締め期間・労働時間・祝日のロジック検証：

```bash
node test/logic.test.mjs
```

---

## 注意

- ローカルモードのデータは**その端末のブラウザ内のみ**。共有・バックアップは CSV 出力、または
  クラウドモードへ移行してください。
- 無料枠（Supabase / GitHub Pages）の範囲内での運用を想定。
- 祝日は2000〜2099年を近似計算（振替休日・国民の休日含む）。
