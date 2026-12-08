# Staging Security Attack Test Suite

Targets **STAGING ONLY**. Never run against production.

## Required Environment Variables

```powershell
$env:SUPABASE_URL="https://<your-staging-ref>.supabase.co"
$env:SUPABASE_ANON_KEY="<your-staging-publishable-or-anon-key>"
$env:TEST_CUSTOMER1_EMAIL="customer1@example.com"
$env:TEST_CUSTOMER1_PASSWORD="..."
$env:TEST_CUSTOMER2_EMAIL="customer2@example.com"
$env:TEST_CUSTOMER2_PASSWORD="..."
$env:TEST_ADMIN_EMAIL="admin@example.com"
$env:TEST_ADMIN_PASSWORD="..."
```

> Both `customer1` and `customer2` must have confirmed emails in Staging Auth (`email_confirmed_at` set), and `admin` must have `role = 'admin'` in `public.profiles`.

## Run

```powershell
node tests/security/run-security-tests.mjs
```
