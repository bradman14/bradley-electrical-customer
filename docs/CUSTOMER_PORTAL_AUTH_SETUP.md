# B.O Customer Portal — Authentication Setup

The customer app now supports passwordless email sign-in. Customers receive a one-time sign-in link, then use the same account on another device.

## 1. Allow the customer app redirect

In Supabase Dashboard, open **Authentication → URL Configuration**.

Add this exact URL to **Redirect URLs**:

`https://bradley-electrical-customer.bradleyodindo.workers.dev`

Do not remove existing redirect URLs. The customer app passes its current origin as the email sign-in redirect.

## 2. Configure email delivery before public launch

Supabase's built-in SMTP is for testing and only sends to addresses authorized on the Supabase organization team. It is not suitable for real customers.

Configure a custom SMTP provider under **Authentication → SMTP Settings** before inviting customers. Use a verified sender/domain and keep SMTP credentials in Supabase settings only; never add them to the Vite frontend or GitHub source.

## 3. Test the sign-in flow

1. Open the customer app and choose **Account**.
2. Enter an email address you can access.
3. Request the secure sign-in link.
4. Open the email and tap the link. It should return to the customer app.
5. Confirm the account shows as signed in.
6. Submit a test booking while signed in, then open the same app on another device and sign in with the same email. The booking should appear in the account history.

Use a test booking only when you are ready to create a real service request; do not create fake production requests.

## 4. What gets linked

- New bookings made while signed in are attached to that authenticated account.
- The private request token already stored on the current device can link that one existing request after sign-in.
- Existing customer records and their quotations/invoices are linked only when their saved email exactly matches the verified sign-in email.
- Older anonymous requests that are not on the current device, or customer records without a matching email, are not automatically claimed by phone number. This avoids exposing another person's records.

## 5. Deploy the customer app

After the auth redirect is configured, deploy the latest `main` branch using the project's existing Wrangler deployment workflow:

```powershell
npm install
npm run deploy
```

Run this from the customer app project folder. Do not place Supabase service-role or secret keys in frontend environment variables. The app uses only the public publishable/anon key.

## Portal data

The portal exposes only customer-facing document fields. Draft quotations and internal business notes are excluded. Customer ownership is enforced in the database; the frontend does not identify customers by phone number alone.
