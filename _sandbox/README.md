# Island Gully Falls | staff and booking sandbox

Local test software only. No admission, external payments, commissions owed, customer email delivery or SMS. Use fictional data. Never upload the contents of the Windows user profile's .igf-test directory. It contains guest data, ticket codes and private login material.

## Windows

Use Node 24 and npm ci. Start-Sandbox.cmd runs the local booking service. The local machine already provisioned for VMM has separate Firebase test accounts. Double-click Staff-Login.cmd and select administrator or entrance. The launcher starts the server if needed and opens a private credential window. Copy the email and password to the local login page and close the window. Only run on a trusted Windows profile. Sign out between operators. Sessions expire after 30 minutes.

- http://127.0.0.1:4782/?ref=operator01 opens the admission-only checkout. Operators 01–10 are fictional. Referral links and QR codes work on the sandbox computer only.
- http://127.0.0.1:4782/admin includes test sales, bookings, customer and consent exports, logos, statements, simulated payouts, reversals, ticket history and scanning.
- http://127.0.0.1:4782/gate uses a separate account with access to ticket checks and test redemption only. Choose today's Jamaica date in checkout. Approve a test booking and save one QR image. Load that image on the gate page or point the camera at the QR. Confirm redemption once. Repeat to verify rejection. Camera access requires permission. The scanner does not grant entry or work offline.
- A phone cannot reach this computer using its own loopback URL. A shared HTTPS backend with protected deployment and mobile device testing is needed before field use.

## Reporting

Daily figures and Monday-based weeks use Jamaica time. Monthly commission reports use approval month. No commission until a policy is saved for that month. Both configured thresholds apply, with zero disabling either condition. Non-retroactive rates apply to the entire booking crossing the tier. A reversal recalculates the original month. Negative balances indicate a test overpayment. All payouts are simulated. Booking export follows the search filter. Marketing export takes only latest settled approved bookings with opt-in per normalized email. Do not use for real campaigns.

## Development

Run npm test with Microsoft Edge. The test server uses an isolated in-memory database and test verifier. Set IGF_TEST_AUTH=firebase to exercise the two local Firebase test accounts. No access is granted by email alone. The server checks the exact Firebase UID for each role. Sign-up is disabled. The Windows account protects the local passwords with DPAPI. For a new trusted Windows installation only, provision.cjs and provision.cjs gate run via Node with the signed-in global Firebase CLI and create new sandbox users. They are not deployment scripts.

SQLite remains the local system of record. All collections are closed to Firestore clients. No synchronization or cloud booking API is enabled. Do not publish the dashboard as a standalone GitHub Pages site. Before deployment provide managed staff provisioning and revocation, secure hosting, role-scoped storage, operational audit and retention controls, payment verification and real device acceptance tests.
