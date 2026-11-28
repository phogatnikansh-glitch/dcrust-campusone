DCRUST CAMPUSONE — POSTGRESQL + RAZORPAY TEST PROJECT
====================================================

This is a college-project demonstration, not an official DCRUST service.
All six student records, teacher identities/contact details, marks, attendance,
fee balances and event information are fictional sample data. Do not present
these as official university records or use them to collect real fees.

FEATURES
- Responsive student portal with six individual demo accounts.
- PostgreSQL database for students, teachers, subjects, attendance, results,
  fee balances and payment records.
- Passwords stored as bcrypt hashes; login sessions stored in PostgreSQL.
- Semester 1-6 sample results (subject-wise grades, credits, SGPA) plus the current semester, loaded from PostgreSQL. Missing sample rows are backfilled on every start (insert-only, never duplicated).
- Faculty names and details attached to attendance subjects.
- Razorpay TEST Checkout order creation and server-side signature + captured
  payment verification. Verified payments update the sample fee balance and
  persist in PostgreSQL.
- Separate authenticated payment page at /payment.html.

SIX DEMO LOGINS (fictional)
Login ID   Roll Number           Password
 aaditya   DCRUST/2022/001       Aadi@123
 student02 DCRUST/2022/002       Dcrust@102
 student03 DCRUST/2022/003       Dcrust@103
 student04 DCRUST/2022/004       Dcrust@104
 student05 DCRUST/2022/005       Dcrust@105
 student06 DCRUST/2022/006       Dcrust@106

LOCAL SETUP
1. Install Node.js 20+ and PostgreSQL.
2. Create an empty PostgreSQL database.
3. Copy .env.example to .env and set DATABASE_URL, SESSION_SECRET and
   Razorpay TEST keys. Never commit .env or expose RAZORPAY_KEY_SECRET.
4. Install packages: npm install
5. Create tables and insert the six sample accounts: npm run seed
   (Run once on a fresh database. Re-running refreshes sample passwords and
   demonstration attendance/results.)
6. Start: npm start
7. Open http://localhost:3000
8. Sign in using any account above. Payments remain unavailable until valid
   Razorpay TEST keys are configured.

RAZORPAY TEST MODE
- Create/sign in to a Razorpay account and enable TEST mode.
- Generate a TEST Key ID and TEST Key Secret in the Razorpay Dashboard.
- Put both into the server environment variables RAZORPAY_KEY_ID and
  RAZORPAY_KEY_SECRET. Only the public Key ID is returned to the browser.
- The Key Secret must stay on the server. Never paste it into HTML, GitHub,
  screenshots, this chat, or a public document.
- Use Razorpay's official test payment instruments only. Test mode does not
  move real money. Do not switch to LIVE keys for a college demo.

DEPLOYMENT (RAILWAY + POSTGRESQL)
1. Connect your Railway account to ChatGPT when prompted, or sign in at
   https://railway.com/ and create a new project.
2. Push this folder to a private GitHub repository, then create a Railway
   service from that repository. Set the service root to this project folder.
3. Add a PostgreSQL service to the same Railway project.
4. Add the app service variables:
   DATABASE_URL = Railway PostgreSQL connection string (use the provided
                  DATABASE_URL reference variable from the PostgreSQL service)
   SESSION_SECRET = a unique random secret of 32+ characters
   NODE_ENV = production
   RAZORPAY_KEY_ID = your Razorpay TEST Key ID
   RAZORPAY_KEY_SECRET = your Razorpay TEST Key Secret
   PGSSLMODE = require only if your database connection requires TLS
5. Deploy the app with start command: npm start
6. Open the app service shell/console and run `npm run seed` once after the
   database is attached. If Railway supports a pre-deploy command, use
   `npm run seed` there for the initial deployment only.
7. Generate a public domain for the app service. Share that HTTPS URL with
   your teacher. Check https://YOUR-DOMAIN/api/health returns database connected.
8. Test login and TEST payment. Do not publish the Razorpay secret or database
   URL in the project report.

IMPORTANT SECURITY / SCOPE
- This is a teaching prototype. Before any real student or fee use, add admin
  authorization, password reset, CSRF protection, audit logs, webhook handling,
  privacy controls, backups, stronger validation and a professional security
  review. The sample student credentials are intentionally public demo values.
- Razorpay payment confirmation is server-verified and recorded in PostgreSQL,
  but this project is not an approved university payment collection system.
- Faculty contact details use example.edu addresses and are invented.

PROJECT FILES
- public/index.html       Student portal UI
- public/payment.html     Authenticated standalone payment page
- server.js               Express API, PostgreSQL sessions and Razorpay API
- schema.sql              PostgreSQL tables
- seed.js                 Six demo student accounts + sample academic data
- package.json            Node dependencies and scripts
- .env.example            Environment variable template (no secrets)
- railway.json            Railway deployment configuration
