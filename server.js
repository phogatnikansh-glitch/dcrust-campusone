require('dotenv').config();
const express = require('express');
const session = require('express-session');
const PgSession = require('connect-pg-simple')(session);
const { Pool } = require('pg');
const bcrypt = require('bcryptjs');
const Razorpay = require('razorpay');
const crypto = require('crypto');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const path = require('path');

const app = express();
const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: process.env.PGSSLMODE === 'require' ? { rejectUnauthorized: false } : undefined });
const isProd = process.env.NODE_ENV === 'production';
app.set('trust proxy', 1);
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: '20kb' }));
app.use(session({
  store: new PgSession({ pool, tableName: 'user_sessions', createTableIfMissing: true }),
  name: 'campusone.sid', secret: process.env.SESSION_SECRET || 'local-development-secret-change-me',
  resave: false, saveUninitialized: false,
  cookie: { httpOnly: true, secure: isProd, sameSite: 'lax', maxAge: 8 * 60 * 60 * 1000 }
}));
app.use(express.static(path.join(__dirname, 'public')));

const limiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: 'draft-7', legacyHeaders: false });
const razorpayReady = !!(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);
const razorpay = razorpayReady ? new Razorpay({ key_id: process.env.RAZORPAY_KEY_ID, key_secret: process.env.RAZORPAY_KEY_SECRET }) : null;

function requireAuth(req, res, next) {
  if (!req.session.studentId) return res.status(401).json({ error: 'Please sign in again.' });
  next();
}
const sgpaOf = rows => rows.length ? (rows.reduce((n,x)=>n + Number(x.credits)*Number(x.grade_points),0) / rows.reduce((n,x)=>n + Number(x.credits),0)).toFixed(2) : '—';
// Results for semesters 1-6 (completed) grouped per semester with a computed SGPA. Read-only.
async function getSemesterResults(client, studentId, onlySemester) {
  const q = await client.query('SELECT semester, subject_name, subject_code, credits, grade, grade_points FROM results WHERE student_id=$1 AND semester BETWEEN 1 AND 6 AND ($2::int IS NULL OR semester=$2) ORDER BY semester, subject_name', [studentId, onlySemester || null]);
  const by = new Map();
  for (const x of q.rows) { if (!by.has(x.semester)) by.set(x.semester, []); by.get(x.semester).push(x); }
  return [...by.entries()].map(([semester, rows]) => ({
    semester, sgpa: sgpaOf(rows), credits: rows.reduce((n,x)=>n + Number(x.credits),0),
    subjects: rows.map(x => [x.subject_name, x.subject_code, x.credits, x.grade, x.grade_points])
  }));
}
async function getStudent(client, studentId) {
  const st = await client.query('SELECT id, login_id, roll_number, full_name, branch, cgpa, sgpa, credits, fee_due_paise FROM students WHERE id=$1', [studentId]);
  if (!st.rowCount) return null;
  const s = st.rows[0];
  const att = await client.query('SELECT sub.subject_name, sub.subject_code, sub.credits, t.full_name AS teacher_name, a.present, a.conducted FROM attendance a JOIN subjects sub ON sub.id=a.subject_id LEFT JOIN teachers t ON t.id=sub.teacher_id WHERE a.student_id=$1 ORDER BY sub.subject_name', [studentId]);
  const grades = await client.query('SELECT subject_name, subject_code, credits, grade, grade_points FROM results WHERE student_id=$1 AND semester=7 ORDER BY subject_name', [studentId]);
  const history = await client.query("SELECT to_char(created_at,'DD Mon YYYY') AS date, razorpay_payment_id AS ref, amount_paise FROM payments WHERE student_id=$1 AND status='verified' ORDER BY created_at DESC LIMIT 20", [studentId]);
  const sem6 = await client.query('SELECT subject_name, subject_code, credits, grade, grade_points FROM results WHERE student_id=$1 AND semester=6 ORDER BY subject_name', [studentId]);
  const subj = await client.query('SELECT sub.subject_name, sub.subject_code, sub.credits, t.full_name AS teacher_name FROM subjects sub LEFT JOIN teachers t ON t.id=sub.teacher_id ORDER BY sub.subject_name');
  const teach = await client.query('SELECT full_name, designation, email, office, office_hours FROM teachers ORDER BY full_name');
  return {
    id: s.login_id, roll: s.roll_number, name: s.full_name, branch: s.branch,
    cgpa: Number(s.cgpa).toFixed(2), sgpa: Number(s.sgpa).toFixed(2), credits: s.credits,
    due: Math.round(s.fee_due_paise / 100),
    attendance: att.rows.map(x => [x.subject_name, x.present, x.conducted]),
    grades: grades.rows.map(x => [x.subject_name, x.subject_code, x.credits, x.grade, x.grade_points]),
    paymentHistory: history.rows.map(x => ({ date: x.date, ref: x.ref, amount: Number(x.amount_paise) / 100 })),
    sem6Results: sem6.rows.map(x => [x.subject_name, x.subject_code, x.credits, x.grade, x.grade_points]),
    sem6Sgpa: sgpaOf(sem6.rows),
    semesterResults: await getSemesterResults(client, studentId),
    subjects: subj.rows.map(x => [x.subject_name, x.subject_code, x.credits, x.teacher_name]),
    faculty: teach.rows.map(x => ({ name:x.full_name, role:x.designation, subject:(subj.rows.find(y=>y.teacher_name===x.full_name)||{}).subject_name||'Faculty', email:x.email, office:x.office, hours:x.office_hours }))
  };
}

app.get('/api/health', async (_req, res) => {
  try { await pool.query('SELECT 1'); res.json({ ok: true, database: 'connected' }); }
  catch (_e) { res.status(503).json({ ok: false, database: 'unavailable' }); }
});
app.get('/api/config', (_req, res) => res.json({ razorpayKeyId: razorpayReady ? process.env.RAZORPAY_KEY_ID : null, paymentMode: 'test' }));
app.post('/api/login', limiter, async (req, res) => {
  try {
    const { loginId, roll, password } = req.body || {};
    if (![loginId, roll, password].every(x => typeof x === 'string' && x.length > 0)) return res.status(400).json({ error: 'Enter login ID, roll number and password.' });
    const q = await pool.query('SELECT id, password_hash FROM students WHERE lower(login_id)=lower($1) AND lower(roll_number)=lower($2) AND is_active=true', [loginId.trim(), roll.trim()]);
    if (!q.rowCount || !(await bcrypt.compare(password, q.rows[0].password_hash))) return res.status(401).json({ error: 'Login details do not match.' });
    req.session.studentId = q.rows[0].id;
    const student = await getStudent(pool, req.session.studentId);
    res.json({ student });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Sign-in failed.' }); }
});
app.get('/api/me', requireAuth, async (req, res) => {
  try { const student = await getStudent(pool, req.session.studentId); if (!student) return res.status(401).json({ error: 'Account not found.' }); res.json({ student }); }
  catch (e) { console.error(e); res.status(500).json({ error: 'Could not load student record.' }); }
});
app.post('/api/change-password', requireAuth, limiter, async (req, res) => {
  try {
    const { currentPassword, newPassword, confirmPassword } = req.body || {};
    if (![currentPassword, newPassword, confirmPassword].every(v => typeof v === 'string' && v.length > 0))
      return res.status(400).json({ error: 'Complete all password fields.' });
    if (newPassword.length < 8 || newPassword.length > 72)
      return res.status(400).json({ error: 'New password must be between 8 and 72 characters.' });
    if (newPassword !== confirmPassword)
      return res.status(400).json({ error: 'New password and confirmation do not match.' });
    if (newPassword === currentPassword)
      return res.status(400).json({ error: 'Choose a password different from your current password.' });
    const q = await pool.query('SELECT password_hash FROM students WHERE id=$1 AND is_active=true', [req.session.studentId]);
    if (!q.rowCount) return res.status(401).json({ error: 'Student account not found.' });
    if (!(await bcrypt.compare(currentPassword, q.rows[0].password_hash)))
      return res.status(400).json({ error: 'Your current password is incorrect.' });
    const hash = await bcrypt.hash(newPassword, 12);
    await pool.query('UPDATE students SET password_hash=$1 WHERE id=$2 AND is_active=true', [hash, req.session.studentId]);
    res.json({ ok: true, message: 'Password changed successfully.' });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Could not change password. Please try again.' }); }
});

app.get('/api/results', requireAuth, async (req, res) => {
  try { res.json({ semesters: await getSemesterResults(pool, req.session.studentId) }); }
  catch (e) { console.error(e); res.status(500).json({ error: 'Could not load results.' }); }
});
app.get('/api/results/:semester', requireAuth, async (req, res) => {
  try {
    const sem = Number(req.params.semester);
    if (!Number.isInteger(sem) || sem < 1 || sem > 6) return res.status(400).json({ error: 'Semester must be between 1 and 6.' });
    const [result] = await getSemesterResults(pool, req.session.studentId, sem);
    if (!result) return res.status(404).json({ error: 'No result found for this semester.' });
    res.json(result);
  } catch (e) { console.error(e); res.status(500).json({ error: 'Could not load results.' }); }
});
app.post('/api/logout', (req, res) => req.session.destroy(() => { res.clearCookie('campusone.sid'); res.json({ ok: true }); }));

app.post('/api/create-order', requireAuth, limiter, async (req, res) => {
  try {
    if (!razorpay) return res.status(503).json({ error: 'Razorpay TEST keys are not configured.' });
    const { amount, currency = 'INR', purpose } = req.body || {};
    if (!Number.isInteger(amount) || amount < 100 || amount > 10000000 || typeof purpose !== 'string' || purpose.length > 100) return res.status(400).json({ error: 'Invalid payment amount or purpose.' });
    const student = await pool.query('SELECT login_id, roll_number, fee_due_paise FROM students WHERE id=$1', [req.session.studentId]);
    if (!student.rowCount || amount > student.rows[0].fee_due_paise) return res.status(400).json({ error: 'Payment exceeds the outstanding balance.' });
    const order = await razorpay.orders.create({ amount, currency, receipt: `campus_${req.session.studentId}_${Date.now()}`.slice(0,40), notes: { studentId: String(req.session.studentId), purpose } });
    await pool.query('INSERT INTO payments(student_id, razorpay_order_id, amount_paise, purpose, status) VALUES($1,$2,$3,$4,$5) ON CONFLICT (razorpay_order_id) DO NOTHING', [req.session.studentId, order.id, amount, purpose, 'created']);
    res.json({ id: order.id, amount: order.amount, currency: order.currency });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Order creation failed.' }); }
});
app.post('/api/verify-payment', requireAuth, limiter, async (req, res) => {
  const client = await pool.connect();
  try {
    if (!razorpay) return res.status(503).json({ verified: false, error: 'Razorpay is not configured.' });
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body || {};
    if (![razorpay_order_id, razorpay_payment_id, razorpay_signature].every(x => typeof x === 'string')) return res.status(400).json({ verified: false });
    const expected = crypto.createHmac('sha256', process.env.RAZORPAY_KEY_SECRET).update(`${razorpay_order_id}|${razorpay_payment_id}`).digest('hex');
    const a = Buffer.from(expected), b = Buffer.from(razorpay_signature);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return res.status(400).json({ verified: false, error: 'Invalid payment signature.' });
    const payment = await razorpay.payments.fetch(razorpay_payment_id);
    if (payment.status !== 'captured' || payment.order_id !== razorpay_order_id) return res.status(400).json({ verified: false, error: 'Payment is not captured for this order.' });
    await client.query('BEGIN');
    const p = await client.query("SELECT id, amount_paise FROM payments WHERE razorpay_order_id=$1 AND student_id=$2 AND status <> 'verified' FOR UPDATE", [razorpay_order_id, req.session.studentId]);
    if (!p.rowCount || Number(p.rows[0].amount_paise) !== Number(payment.amount)) throw new Error('Payment order does not match this student or amount.');
    await client.query("UPDATE payments SET razorpay_payment_id=$1, status='verified', verified_at=NOW() WHERE id=$2", [razorpay_payment_id, p.rows[0].id]);
    await client.query('UPDATE students SET fee_due_paise=GREATEST(0,fee_due_paise-$1) WHERE id=$2', [p.rows[0].amount_paise, req.session.studentId]);
    await client.query('COMMIT');
    res.json({ verified: true, student: await getStudent(pool, req.session.studentId) });
  } catch (e) { await client.query('ROLLBACK').catch(()=>{}); console.error(e); res.status(400).json({ verified: false, error: e.message || 'Verification failed.' }); }
  finally { client.release(); }
});

const port = process.env.PORT || 3000;
app.listen(port, () => console.log(`CampusOne listening on ${port}`));
