# Raj Mahal Dalsingsarai

A single responsive storefront with customer accounts, live catalog and order updates, and a restricted seller panel. Firebase Authentication protects accounts; Realtime Database rules keep profile and order data private; Cloud Functions validate stock, calculate order totals, and restrict seller actions.

The interface uses lightweight CSS 3D hover/entrance effects and a floating hero detail, with reduced-motion preferences respected. New accounts receive a Firebase email verification link; customers can resend or re-check it, and checkout is blocked until Firebase confirms the email. This is link verification, not an emailed OTP.

## Important payment boundary

The current checkout supports UPI deep links and manual UTR review by the seller. It does **not** automatically verify a bank transfer, and Dodo Payments/cards are not wired up. Do not mark an order paid until the payment is confirmed in the merchant account. An active Dodo merchant account, current API documentation, API key, and webhook secret are needed to implement and test automated checkout and webhook verification. Keep all gateway secrets in Firebase Secret Manager, never in the browser or Git.

This is a small-store MVP, not a Flipkart-scale marketplace. It has no courier integration, automated refunds, tax invoices, image upload/storage, or multi-seller support.

The original HTML contained an owner password in browser code and saved customer passwords in its database. Neither is included or imported. Treat the exposed owner credential as compromised and rotate it. Old customer records are intentionally not migrated; review and securely remove any legacy plaintext passwords in Firebase after preserving only necessary, non-sensitive business records.

## Firebase setup

The Firebase project ID is `rajmahaldalsingsarai`, matching the project configuration supplied with the original page. Deploy only after confirming that you own/administer that project.

1. In Firebase Console, enable **Authentication → Email/Password** and add the Hosting domain to Authorized domains.
2. Upgrade the project to the **Blaze** plan before deploying Cloud Functions. Review billing limits and alerts.
3. Configure Firebase App Check with reCAPTCHA v3 for the Hosting domain. Replace `SET_RECAPTCHA_V3_SITE_KEY` in `index.html` with the public site key. Order creation enforces App Check.
4. Create the owner's account using the site, verify the email, then copy that user's UID from Firebase Authentication. In Realtime Database, set `adminUids/<OWNER_UID>` to boolean `true`. Rules intentionally prevent changing this through the browser.
5. From a trusted terminal, run:

   ```sh
   npm --prefix functions install
   npx firebase-tools login
   npx firebase-tools use rajmahaldalsingsarai
   npx firebase-tools deploy --only database,functions,hosting
   ```

6. Log in as the configured owner, open **Seller Hub → Products**, and use **Load sample catalog** or add the store's verified product data. Customer orders and profile updates then appear live in the seller panel.

Database rules deny client writes to orders and products. Cloud Functions derive item prices and stock from the live catalog; customers cannot set their own order total or payment status. The owner must manually verify UPI references before accepting orders.

## Deployment status

The GitHub repository is a source repository, not the production host. Hosting and backend deployment require access to the Firebase project and the setup above; no Firebase deploy credentials or Dodo merchant secrets are stored here.
