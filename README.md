# Route Collection Ledger

A cloud-synced web app for tracking customer collections across **G.Madugulu**, **Paderu**, **Madugula**, **Kothakota**, **Chodavaram**, and **Jollaput**, hosted on **GitHub Pages** with **Supabase** as the cloud database.

## Features
- **6 Route Cities**: `G.Madugulu`, `Paderu`, `Madugula`, `Kothakota`, `Chodavaram`, `Jollaput` + `All Cities` overview.
- **Automatic Balance Calculation**: `Updated Balance = Opening Balance + Total Debit - Total Credit`.
- **Customer Management**: Add new customers, rename customers, edit opening balance/city/phone/notes, and remove customers with confirmation.
- **Payment & Ledger History**: Record Debit (`+`) and Credit (`-`) entries with live balance preview, dates, notes, and full transaction history.
- **4-Week Transaction Auto-Cleanup**: Keeps up to 4 weeks (28 days) of transaction history. Older entries are automatically rolled into each customer's Opening Balance and deleted so your Updated Balance stays accurate.
- **Excel & CSV Export**: Export multi-sheet Excel (`.xlsx` with `Customer Balances`, `City Summary`, and `Transactions` sheets) or `.csv` anytime.
- **Cloud Sync & Security**: Email/password login via Supabase Auth + Row Level Security (RLS) + optional 4-digit quick-lock PIN on your phone.

## Deploying to Your Live URL (GitHub Pages + Supabase)

### 1. Set up Supabase Cloud Database
1. Create a free project in [Supabase](https://supabase.com/).
2. Open **SQL Editor** in your Supabase dashboard and run [`supabase/schema.sql`](./supabase/schema.sql).
3. Copy your **Project URL** and **Anon Key** from **Project Settings → API**.

### 2. Publish to GitHub Pages
1. Push this repository to GitHub on the `main` branch.
2. In your GitHub repo:
   - Go to **Settings → Pages → Build and deployment → Source** and select **GitHub Actions**.
   - *(Optional)* Go to **Settings → Secrets and variables → Actions → Variables** and add `SUPABASE_URL` and `SUPABASE_ANON_KEY` so the deployed site connects automatically without typing keys.
3. Wait ~1 minute for the **Deploy Route Collection Ledger to GitHub Pages** workflow to finish, then open your live URL:
   `https://<your-github-username>.github.io/<your-repo-name>/`
