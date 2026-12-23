# Island Gully Falls · local booking sandbox

This is a local Phase 1 build for VMM and Kacey. Use fictional guests only. No card fields, external payments, email delivery, SMS, admission or commission payouts. The published GitHub Pages site is unchanged. Do not upload this HTML by itself. Its API needs a running server.

## Try a booking on Windows

With Node 24 installed, double-click Start-Sandbox.cmd from the extracted folder. First run installs the locked dependencies if missing. Keep the terminal open. Stop with Ctrl+C. On another operating system use npm ci then npm start.

- Open http://127.0.0.1:4782/?ref=operator01 on the server computer. Use a fresh private window for a direct booking. IDs operator01 through operator10 are fictional. The last explicit link in a tab wins. Unknown or inactive referrals block checkout.
- Choose a date and quantities. Use Sample Guest and guest@example.invalid. Review and simulate decline. No tickets or credit should appear.
- Try again and simulate approval. Compare the guest and IGF previews. Scan each QR as text. Each contains an opaque IGF-TEST identifier without guest information. No scan grants admission.
- Refresh the confirmation to retrieve the same tickets. New booking clears the current order in the tab and keeps the referral. Closing a tab may lose the recovery token. Separate bookings are separate test sales.
- Run npm test with Microsoft Edge installed for the mobile browser test. This uses an isolated in-memory database.

## Review of mainline123/island-gully-falls-tickets

Reviewed snapshot 9dfc3b036d064c6d1f74f220de76fad13c8a1918. The original four files provide responsive visuals, guest fields, ticket counts, USD totals, referral label, browser-only simulated checkout, guest and staff previews, mail draft and one shared demo QR. Approval used a browser-generated reference while the guest preview showed a fixed sample reference. No persistent bookings, payment verification, unique issuance, staff authentication or referral accounting were present.

The local build keeps the logo, waterfall, layout and illustrative prices. A loopback Node server validates visits against Jamaica's date and prices adults at USD 25 and children at USD 15 in integer cents. Review freezes the order. The simulator commits the first outcome, test tickets and optional attribution in one SQLite transaction. Replays return the stored result. Marketing opt-in is independent of ticket issuance. The previews use the same booking record. No mail draft or outbound messaging is wired up.

## Storage and boundaries

The database is %USERPROFILE%\\.igf-test\\sandbox.sqlite outside the project. It stores contact fields, optional consent time, visit date, quantities, totals, status, referral, test ticket tokens and timestamps. Pending reviews and declined attempts persist. There is no automatic expiry. Delete only this sandbox database after stopping the server if a reset is required. Anyone with file access can read it. Never share it. The server binds only to 127.0.0.1 and serves an explicit file list. The per-tab order key allows confirmation recovery. There is no production authentication or public hosting. Test attribution is not a payable ledger.

## Before deployment

- Phase 2 requires authenticated staff, admin and operator roles with server-side record isolation, operator maintenance, attendance scanning and atomic redemption, cancellations, refunds, reporting, exports and consent withdrawals. Define configurable 10/20/30 percent tiers after Kacey specifies monthly thresholds, count rules and retroactivity. Do not pay commissions from simulated outcomes.
- Phase 3 requires separate production infrastructure, an approved IGF merchant account, server-side provider verification including amount, currency and event deduplication, approved transactional sender, data retention policy, security review, staff training and launch authorization. No production flag can enable the simulator as a processor.
