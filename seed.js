require('dotenv').config();
const fs = require('fs');
const { Pool } = require('pg');
const bcrypt = require('bcryptjs');
const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: process.env.PGSSLMODE === 'require' ? { rejectUnauthorized: false } : undefined });
const students = [
 ['aaditya','DCRUST/2022/001','Aadi@123','Aaditya Sharma','8.62','8.74',148,18500],
 ['student02','DCRUST/2022/002','Dcrust@102','Rohan Verma','8.10','8.25',146,12000],
 ['student03','DCRUST/2022/003','Dcrust@103','Priya Malik','9.02','9.10',148,0],
 ['student04','DCRUST/2022/004','Dcrust@104','Arjun Dahiya','7.84','7.90',144,22000],
 ['student05','DCRUST/2022/005','Dcrust@105','Simran Kaur','8.55','8.66',148,5000],
 ['student06','DCRUST/2022/006','Dcrust@106','Kartik Hooda','7.96','8.02',142,15000]
];
const teachers = [
 ['Dr. Meera Khanna','Professor · Project Coordinator','meera.khanna@example.edu','ECE Block · Room 214','Mon–Wed, 11:00 AM–1:00 PM'],
 ['Dr. Arvind Malik','Associate Professor','arvind.malik@example.edu','ECE Block · Room 208','Tue–Thu, 12:00–2:00 PM'],
 ['Dr. Ritu Sharma','Assistant Professor','ritu.sharma@example.edu','ECE Block · Room 216','Mon–Fri, 10:00–11:00 AM'],
 ['Mr. Karan Dahiya','Assistant Professor','karan.dahiya@example.edu','ECE Block · Room 203','Wed–Fri, 1:00–3:00 PM'],
 ['Dr. Nisha Bansal','Associate Professor','nisha.bansal@example.edu','ECE Block · Room 211','Mon–Tue, 2:00–3:00 PM']
];
const subjects = [['Major Project','ECE401',6],['Wireless Communication','ECE402',4],['VLSI Design','ECE403',4],['Digital Signal Processing','ECE404',4],['Professional Elective','ECE405',3]];
const sem6 = [['Digital Communication','ECE306',4],['Microprocessors & Microcontrollers','ECE307',4],['Antenna & Wave Propagation','ECE308',4],['Control Systems','ECE309',4],['Communication Lab','ECE310',2],['Open Elective','OE306',3]];
const grades = [['A+',10],['A',9],['B+',8],['A',9],['B+',8],['A',9]];
// Fictional sample result records for semesters 1-5 (semester 6 is seeded below). Not official DCRUST data.
const pastSemesters = {
 1:[['Engineering Mathematics I','MAT101',4],['Engineering Physics','PHY101',4],['Programming for Problem Solving','CSE101',3],['Basic Electrical Engineering','EEE101',3],['Engineering Graphics','MEC101',2],['Physics Lab','PHY102',1],['Workshop Practice','MEC102',2]],
 2:[['Engineering Mathematics II','MAT201',4],['Engineering Chemistry','CHE201',4],['Basic Electronics','ECE201',3],['Data Structures','CSE201',3],['Communication Skills','HUM201',2],['Chemistry Lab','CHE202',1],['Electronics Lab','ECE202',1]],
 3:[['Network Analysis','ECE301',4],['Analog Electronics','ECE302',4],['Digital Electronics','ECE303',4],['Signals & Systems','ECE304',4],['Probability & Statistics','MAT301',3],['Analog Electronics Lab','ECE305',1]],
 4:[['Electromagnetic Theory','ECE411',4],['Analog Communication','ECE412',4],['Linear Integrated Circuits','ECE413',4],['Computer Organization','CSE401',3],['Environmental Science','HUM401',2],['Communication Systems Lab','ECE414',1]],
 5:[['Digital Signal Processing Basics','ECE501',4],['Microwave Engineering','ECE502',4],['Embedded Systems','ECE503',4],['VLSI Fundamentals','ECE504',3],['Professional Elective I','PE501',3],['Embedded Systems Lab','ECE505',1]]
};
// Idempotent: only inserts missing rows, never updates or deletes existing results.
async function backfillResults(c){
 await c.query('ALTER TABLE results DROP CONSTRAINT IF EXISTS results_subject_code_key');
 let added=0;
 for(let si=0;si<students.length;si++){
  const q=await c.query('SELECT id FROM students WHERE login_id=$1',[students[si][0]]);
  if(!q.rowCount) continue;
  const sid=q.rows[0].id;
  for(const [sem,list] of Object.entries(pastSemesters)) for(let j=0;j<list.length;j++){
   const g=grades[(j+si+Number(sem))%grades.length];
   const r=await c.query('INSERT INTO results(student_id,semester,subject_name,subject_code,credits,grade,grade_points) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(student_id,semester,subject_code) DO NOTHING',[sid,Number(sem),...list[j],...g]);
   added+=r.rowCount;
  }
  // Semester 6 sample rows too, in case an older database is missing any (existing rows untouched).
  for(let j=0;j<sem6.length;j++){const g=grades[(j+si)%grades.length];const r=await c.query('INSERT INTO results(student_id,semester,subject_name,subject_code,credits,grade,grade_points) VALUES($1,6,$2,$3,$4,$5,$6) ON CONFLICT(student_id,semester,subject_code) DO NOTHING',[sid,...sem6[j],...g]);added+=r.rowCount}
 }
 return added;
}
(async()=>{
 const c=await pool.connect();
 try {
  if(process.argv.includes('--if-missing')){
   const t=await c.query("SELECT to_regclass('public.students') AS t");
   if(t.rows[0].t){const n=await c.query('SELECT count(*)::int AS n FROM students');if(n.rows[0].n>0){console.log('Database already initialized ('+n.rows[0].n+' students); skipping seed.');await c.query('BEGIN');const added=await backfillResults(c);await c.query('COMMIT');console.log('Sample results backfill (semesters 1-6): '+added+' rows added.');return}}
  }
  await c.query('BEGIN'); await c.query(fs.readFileSync('schema.sql','utf8'));await c.query('ALTER TABLE results DROP CONSTRAINT IF EXISTS results_subject_code_key');
  const teacherIds=[];
  for(const t of teachers){let q=await c.query('INSERT INTO teachers(full_name,designation,email,office,office_hours) VALUES($1,$2,$3,$4,$5) ON CONFLICT(full_name) DO UPDATE SET designation=EXCLUDED.designation,email=EXCLUDED.email,office=EXCLUDED.office,office_hours=EXCLUDED.office_hours RETURNING id',[...t]);if(!q.rowCount)q=await c.query('SELECT id FROM teachers WHERE full_name=$1',[t[0]]);teacherIds.push(q.rows[0].id)}
  const subjectIds=[];
  for(let i=0;i<subjects.length;i++){const x=subjects[i];let q=await c.query('INSERT INTO subjects(subject_name,subject_code,credits,teacher_id) VALUES($1,$2,$3,$4) ON CONFLICT(subject_code) DO UPDATE SET subject_name=EXCLUDED.subject_name,credits=EXCLUDED.credits,teacher_id=EXCLUDED.teacher_id RETURNING id',[...x,teacherIds[i]]);subjectIds.push(q.rows[0].id)}
  for(let si=0;si<students.length;si++){
   const s=students[si], hash=await bcrypt.hash(s[2],12);
   let q=await c.query(`INSERT INTO students(login_id,roll_number,password_hash,full_name,branch,cgpa,sgpa,credits,fee_due_paise) VALUES($1,$2,$3,$4,'ECE',$5,$6,$7,$8) ON CONFLICT(login_id) DO UPDATE SET password_hash=EXCLUDED.password_hash RETURNING id`,[s[0],s[1],hash,s[3],s[4],s[5],s[6],s[7]*100]);
   const sid=q.rows[0].id;
   for(let j=0;j<subjects.length;j++){const present=[36,34,32,35,38][j]-(si%3);await c.query('INSERT INTO attendance(student_id,subject_id,present,conducted) VALUES($1,$2,$3,40) ON CONFLICT(student_id,subject_id) DO UPDATE SET present=EXCLUDED.present,conducted=EXCLUDED.conducted',[sid,subjectIds[j],present])}
   for(let j=0;j<sem6.length;j++){const x=sem6[j],g=grades[(j+si)%grades.length];await c.query('INSERT INTO results(student_id,semester,subject_name,subject_code,credits,grade,grade_points) VALUES($1,6,$2,$3,$4,$5,$6) ON CONFLICT(student_id,semester,subject_code) DO UPDATE SET grade=EXCLUDED.grade,grade_points=EXCLUDED.grade_points',[sid,...x,...g])}
   const currentGrades=[['Major Project','ECE401',6,'A+',10],['Wireless Communication','ECE402',4,'A',9],['VLSI Design','ECE403',4,'A',9],['Digital Signal Processing','ECE404',4,'B+',8],['Professional Elective','ECE405',3,'A',9]];
   for(const g of currentGrades) await c.query('INSERT INTO results(student_id,semester,subject_name,subject_code,credits,grade,grade_points) VALUES($1,7,$2,$3,$4,$5,$6) ON CONFLICT(student_id,semester,subject_code) DO NOTHING',[sid,...g]);
  }
  await backfillResults(c);
  await c.query('COMMIT'); console.log('Database schema and six sample accounts seeded.');
 }catch(e){await c.query('ROLLBACK');console.error(e);process.exitCode=1}finally{c.release();await pool.end()}
})();
