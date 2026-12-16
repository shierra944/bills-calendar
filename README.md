# Bill calendar

Enter bills on any day and see totals by month, week, day or biller. Sign in to see the same bills on every device.

It's plain HTML, CSS and JavaScript, with nothing to build. While `config.js` is blank, the app has no login and saves bills only in the browser.

## Setting up sync

1. **Supabase database.** In the Supabase project, go to Project Settings > Integrations and connect this GitHub repository. Set the working directory to `.`, turn on **Deploy to production**, and use `main` as the production branch. The next push to `main` creates the tables. (You can instead paste the file in `supabase/migrations` into the SQL Editor and run it, but don't do both.)
2. **Keys.** Copy the project URL and the **publishable** key (`sb_publishable_...`) into `config.js`, then push. The publishable key is meant to be public. Never commit a secret key or the database password.
3. **Hosting.** In Vercel, import this repository. Vercel only imports personal repositories you own, so if Supabase and Vercel use different GitHub accounts, keep a copy of the repository in each and push to both. Choose the "Other" framework and leave the build settings empty. Every push to `main` publishes the app.
4. **Login links.** In Supabase, go to Authentication > URL Configuration and set the Site URL to the Vercel address. Confirmation and password reset emails link there.
5. **Your account.** Open the Vercel address and create an account. Supabase's built-in email service only delivers to members of the Supabase project, so use the email address you signed up to Supabase with.
6. **Close sign-ups (optional).** Once everyone has an account, turn off new sign-ups in Supabase under Authentication.

## Files

- `app.js`: the calendar, forms and filters
- `store.js`: saving and loading, online and in the browser
- `account.js`: signing in and keeping devices in sync
- `supabase/migrations/`: the database tables and the rules that keep each account's bills private
- `vendor/supabase.js`: Supabase's client library, version 2.120.0
