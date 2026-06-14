import { Pool } from 'pg';
import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';

dotenv.config();

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

const DEFAULT_DEPARTMENTS = [
  { id: 'dep_1', name: 'معاونت بهره‌برداری', code: 'OP', description: 'مدیریت و پایش واحدهای تولیدی و زنجیره ارزش کارخانه', status: 'ACTIVE', level: 'vice-presidency' },
  { id: 'dep_2', name: 'معاونت توسعه', code: 'DEV', description: 'طراحی برنامه‌ریزی و اجرای پروژه‌های نوسازی و فنی', status: 'ACTIVE', level: 'vice-presidency' },
  { id: 'dep_3', name: 'معاونت خرید', code: 'PUR', description: 'تأمین مواد اولیه تجهیزات و قطعات فنی زنجیره تامین فولاد', status: 'ACTIVE', level: 'vice-presidency' },
  { id: 'dep_4', name: 'معاونت فروش', code: 'SAL', description: 'بازاریابی لجستیک و فروش محصولات صادراتی و داخلی', status: 'ACTIVE', level: 'vice-presidency' },
  { id: 'dep_5', name: 'معاونت برنامه‌ریزی و کنترل پروژه', code: 'PLAN', description: 'برنامه‌ریزی استراتژیک کارخانه و کنترل پیشرفت اهداف کلان', status: 'ACTIVE', level: 'vice-presidency' }
];

export async function initDB() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id text PRIMARY KEY,
      username text UNIQUE,
      password text,
      name text,
      role text,
      division text,
      permissions jsonb
    );

    CREATE TABLE IF NOT EXISTS departments (
      id text PRIMARY KEY,
      name text,
      code text,
      description text,
      status text,
      level text,
      parentId text
    );

    CREATE TABLE IF NOT EXISTS planning (
      id integer PRIMARY KEY,
      year integer,
      goalType text,
      goalTitle text,
      programTitle text,
      programNumber text,
      activityTitle text,
      activityNumber text,
      indicatorType text,
      weight integer,
      division text,
      managerLevel text,
      supervisorLevel text,
      startDate text,
      endDate text,
      status text,
      requestReason text,
      newProposedEndDate text
    );

    CREATE TABLE IF NOT EXISTS planning_monthly_targets (
      planning_id integer REFERENCES planning(id) ON DELETE CASCADE,
      month integer,
      target integer,
      PRIMARY KEY (planning_id, month)
    );

    CREATE TABLE IF NOT EXISTS reports (
      id text PRIMARY KEY,
      division text,
      year integer,
      month integer,
      status text,
      submittedAt text,
      verifiedAt text,
      completedAt text
    );

    CREATE TABLE IF NOT EXISTS report_items (
      report_id text REFERENCES reports(id) ON DELETE CASCADE,
      activityNumber text,
      programTitle text,
      activityTitle text,
      indicatorType text,
      managerLevel text,
      supervisorLevel text,
      startDate text,
      endDate text,
      plannedProgress integer,
      actualProgress integer,
      documents text,
      attachments jsonb,
      failureReasons text,
      previousDeviation numeric,
      previousResult text,
      managerVerifiedProgress integer,
      managerVerificationDate text,
      managerResult text,
      managerComment text,
      vpDecision text,
      vpComment text,
      deviationCalculated numeric,
      PRIMARY KEY (report_id, activityNumber)
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id text PRIMARY KEY,
      targetRole text,
      targetDivision text,
      username text,
      message text,
      timestamp text,
      read boolean,
      type text
    );
  `);

  const res = await pool.query(`SELECT COUNT(*)::int as cnt FROM departments`);
  if (res.rows[0].cnt === 0) {
    for (const d of DEFAULT_DEPARTMENTS) {
      await pool.query(
        `INSERT INTO departments(id,name,code,description,status,level) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING`,
        [d.id, d.name, d.code, d.description, d.status, d.level]
      );
    }
  } else {
    await pool.query(`
      UPDATE departments
      SET name = CASE
        WHEN name IN ('معاونت بهرهبرداری','معاونت بهره برداری') THEN 'معاونت بهره‌برداری'
        WHEN name IN ('معاونت برنامهریزی و کنترل پروه','معاونت برنامه ریزی و کنترل پروژه') THEN 'معاونت برنامه‌ریزی و کنترل پروژه'
        ELSE name
      END
      WHERE name IN ('معاونت بهرهبرداری','معاونت بهره برداری','معاونت برنامهریزی و کنترل پروه','معاونت برنامه ریزی و کنترل پروژه')
    `);
  }

  const ures = await pool.query(`SELECT COUNT(*)::int as cnt FROM users`);
  if (ures.rows[0].cnt === 0) {
    const dbPath = path.join(process.cwd(), 'data', 'db.json');
    if (fs.existsSync(dbPath)) {
      try {
        const raw = fs.readFileSync(dbPath, 'utf-8');
        const parsed = JSON.parse(raw);
        await migrateFromJson(parsed);
        console.log('Migrated data/db.json into normalized Postgres tables');
      } catch (err) {
        console.error('Migration failed:', err);
      }
    }
  }
}

async function migrateFromJson(parsed: any) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    if (Array.isArray(parsed.users)) {
      for (const u of parsed.users) {
        await client.query(
          `INSERT INTO users(id,username,password,name,role,division,permissions) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (id) DO UPDATE SET username=EXCLUDED.username`,
          [u.id, u.username, u.password || null, u.name, u.role, u.division || null, u.permissions || {}]
        );
      }
    }

    if (Array.isArray(parsed.departments)) {
      for (const d of parsed.departments) {
        await client.query(
          `INSERT INTO departments(id,name,code,description,status,level,parentId) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name`,
          [d.id, d.name, d.code || null, d.description || null, d.status || 'ACTIVE', d.level || 'vice-presidency', d.parentId || null]
        );
      }
    }

    if (Array.isArray(parsed.planning)) {
      for (const p of parsed.planning) {
        await client.query(
          `INSERT INTO planning(id,year,goalType,goalTitle,programTitle,programNumber,activityTitle,activityNumber,indicatorType,weight,division,managerLevel,supervisorLevel,startDate,endDate,status,requestReason,newProposedEndDate) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
          [
            p.id,
            p.year,
            p.goalType || null,
            p.goalTitle || null,
            p.programTitle || null,
            p.programNumber || null,
            p.activityTitle || null,
            p.activityNumber || null,
            p.indicatorType || null,
            p.weight || null,
            p.division || null,
            p.managerLevel || null,
            p.supervisorLevel || null,
            p.startDate || null,
            p.endDate || null,
            p.status || 'ACTIVE',
            p.requestReason || null,
            p.newProposedEndDate || null
          ]
        );

        if (p.monthlyTargets) {
          for (const monthKey of Object.keys(p.monthlyTargets)) {
            const month = parseInt(monthKey, 10);
            await client.query(
              `INSERT INTO planning_monthly_targets(planning_id,month,target) VALUES($1,$2,$3)`,
              [p.id, month, p.monthlyTargets[monthKey]]
            );
          }
        }
      }
    }

    if (Array.isArray(parsed.reports)) {
      for (const r of parsed.reports) {
        await client.query(
          `INSERT INTO reports(id,division,year,month,status,submittedAt,verifiedAt,completedAt) VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,
          [r.id, r.division || null, r.year || null, r.month || null, r.status || 'DRAFT', r.submittedAt || null, r.verifiedAt || null, r.completedAt || null]
        );

        if (Array.isArray(r.items)) {
          for (const item of r.items) {
            await client.query(
              `INSERT INTO report_items(report_id,activityNumber,programTitle,activityTitle,indicatorType,managerLevel,supervisorLevel,startDate,endDate,plannedProgress,actualProgress,documents,attachments,failureReasons,previousDeviation,previousResult,managerVerifiedProgress,managerVerificationDate,managerResult,managerComment,vpDecision,vpComment,deviationCalculated) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23)`,
              [
                r.id,
                item.activityNumber || null,
                item.programTitle || null,
                item.activityTitle || null,
                item.indicatorType || null,
                item.managerLevel || null,
                item.supervisorLevel || null,
                item.startDate || null,
                item.endDate || null,
                item.plannedProgress || null,
                item.actualProgress || null,
                item.documents || null,
                item.attachments || [],
                item.failureReasons || null,
                item.previousDeviation || null,
                item.previousResult || null,
                item.managerVerifiedProgress || null,
                item.managerVerificationDate || null,
                item.managerResult || null,
                item.managerComment || null,
                item.vpDecision || null,
                item.vpComment || null,
                item.deviationCalculated || null
              ]
            );
          }
        }
      }
    }

    if (Array.isArray(parsed.notifications)) {
      for (const n of parsed.notifications) {
        await client.query(
          `INSERT INTO notifications(id,targetRole,targetDivision,username,message,timestamp,read,type) VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,
          [n.id, n.targetRole || null, n.targetDivision || null, n.username || null, n.message || null, n.timestamp || null, n.read || false, n.type || 'INFO']
        );
      }
    }

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export async function readDb() {
  const db: any = { users: [], planning: [], reports: [], notifications: [], departments: [] };

  const ures = await pool.query(`SELECT id,username,password,name,role,division,permissions FROM users ORDER BY id`);
  db.users = ures.rows.map((r: any) => ({
    id: r.id,
    username: r.username,
    password: r.password,
    name: r.name,
    role: r.role,
    division: r.division,
    permissions: r.permissions || {}
  }));

  const dres = await pool.query(`SELECT id,name,code,description,status,level,parentId FROM departments ORDER BY id`);
  db.departments = dres.rows.map((r: any) => ({
    id: r.id,
    name: r.name,
    code: r.code,
    description: r.description,
    status: r.status,
    level: r.level,
    parentId: r.parentid
  }));

  const pres = await pool.query(`SELECT id,year,goalType,goalTitle,programTitle,programNumber,activityTitle,activityNumber,indicatorType,weight,division,managerLevel,supervisorLevel,startDate,endDate,status,requestReason,newProposedEndDate FROM planning ORDER BY id`);
  const targetRes = await pool.query(`SELECT planning_id,month,target FROM planning_monthly_targets ORDER BY planning_id,month`);
  const planningTargetsMap: Record<string, any> = {};
  for (const row of targetRes.rows) {
    if (!planningTargetsMap[row.planning_id]) planningTargetsMap[row.planning_id] = {};
    planningTargetsMap[row.planning_id][row.month] = row.target;
  }

  db.planning = pres.rows.map((r: any) => ({
    id: r.id,
    year: r.year,
    goalType: r.goaltype,
    goalTitle: r.goaltitle,
    programTitle: r.programtitle,
    programNumber: r.programnumber,
    activityTitle: r.activitytitle,
    activityNumber: r.activitynumber,
    indicatorType: r.indicatortype,
    weight: r.weight,
    division: r.division,
    managerLevel: r.managerlevel,
    supervisorLevel: r.supervisorlevel,
    startDate: r.startdate,
    endDate: r.enddate,
    monthlyTargets: planningTargetsMap[r.id] || {},
    status: r.status,
    requestReason: r.requestreason,
    newProposedEndDate: r.newproposedenddate
  }));

  const rres = await pool.query(`SELECT id,division,year,month,status,submittedAt,verifiedAt,completedAt FROM reports ORDER BY year,month`);
  const itemRes = await pool.query(`SELECT report_id,activityNumber,programTitle,activityTitle,indicatorType,managerLevel,supervisorLevel,startDate,endDate,plannedProgress,actualProgress,documents,attachments,failureReasons,previousDeviation,previousResult,managerVerifiedProgress,managerVerificationDate,managerResult,managerComment,vpDecision,vpComment,deviationCalculated FROM report_items ORDER BY report_id,activityNumber`);
  const reportItemsMap: Record<string, any[]> = {};
  for (const row of itemRes.rows) {
    if (!reportItemsMap[row.report_id]) reportItemsMap[row.report_id] = [];
    reportItemsMap[row.report_id].push({
      activityNumber: row.activitynumber,
      programTitle: row.programtitle,
      activityTitle: row.activitytitle,
      indicatorType: row.indicatortype,
      managerLevel: row.managerlevel,
      supervisorLevel: row.supervisorlevel,
      startDate: row.startdate,
      endDate: row.enddate,
      plannedProgress: row.plannedprogress,
      actualProgress: row.actualprogress,
      documents: row.documents,
      attachments: row.attachments || [],
      failureReasons: row.failurereasons,
      previousDeviation: row.previousdeviation,
      previousResult: row.previousresult,
      managerVerifiedProgress: row.managerverifiedprogress,
      managerVerificationDate: row.managerverificationdate,
      managerResult: row.managerresult,
      managerComment: row.managercomment,
      vpDecision: row.vpdecision,
      vpComment: row.vpcomment,
      deviationCalculated: row.deviationcalculated
    });
  }
  db.reports = rres.rows.map((r: any) => ({
    id: r.id,
    division: r.division,
    year: r.year,
    month: r.month,
    status: r.status,
    items: reportItemsMap[r.id] || [],
    submittedAt: r.submittedat,
    verifiedAt: r.verifiedat,
    completedAt: r.completedat
  }));

  const nres = await pool.query(`SELECT id,targetRole,targetDivision,username,message,timestamp,read,type FROM notifications ORDER BY timestamp DESC`);
  db.notifications = nres.rows.map((r: any) => ({
    id: r.id,
    targetRole: r.targetrole,
    targetDivision: r.targetdivision,
    username: r.username,
    message: r.message,
    timestamp: r.timestamp,
    read: r.read,
    type: r.type
  }));

  return db;
}

export async function writeDb(data: any) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    await client.query('TRUNCATE TABLE report_items, reports, planning_monthly_targets, planning, notifications, users, departments RESTART IDENTITY CASCADE');

    for (const u of data.users || []) {
      await client.query(
        `INSERT INTO users(id,username,password,name,role,division,permissions) VALUES($1,$2,$3,$4,$5,$6,$7)`,
        [u.id, u.username, u.password || null, u.name, u.role, u.division || null, u.permissions || {}]
      );
    }

    for (const d of data.departments || []) {
      await client.query(
        `INSERT INTO departments(id,name,code,description,status,level,parentId) VALUES($1,$2,$3,$4,$5,$6,$7)`,
        [d.id, d.name, d.code || null, d.description || null, d.status || 'ACTIVE', d.level || 'vice-presidency', d.parentId || null]
      );
    }

    for (const p of data.planning || []) {
      await client.query(
        `INSERT INTO planning(id,year,goalType,goalTitle,programTitle,programNumber,activityTitle,activityNumber,indicatorType,weight,division,managerLevel,supervisorLevel,startDate,endDate,status,requestReason,newProposedEndDate) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
        [
          p.id,
          p.year,
          p.goalType || null,
          p.goalTitle || null,
          p.programTitle || null,
          p.programNumber || null,
          p.activityTitle || null,
          p.activityNumber || null,
          p.indicatorType || null,
          p.weight || null,
          p.division || null,
          p.managerLevel || null,
          p.supervisorLevel || null,
          p.startDate || null,
          p.endDate || null,
          p.status || 'ACTIVE',
          p.requestReason || null,
          p.newProposedEndDate || null
        ]
      );
      if (p.monthlyTargets) {
        for (const monthKey of Object.keys(p.monthlyTargets)) {
          const month = parseInt(monthKey, 10);
          await client.query(
            `INSERT INTO planning_monthly_targets(planning_id,month,target) VALUES($1,$2,$3)`,
            [p.id, month, p.monthlyTargets[monthKey]]
          );
        }
      }
    }

    for (const r of data.reports || []) {
      await client.query(
        `INSERT INTO reports(id,division,year,month,status,submittedAt,verifiedAt,completedAt) VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,
        [r.id, r.division || null, r.year || null, r.month || null, r.status || 'DRAFT', r.submittedAt || null, r.verifiedAt || null, r.completedAt || null]
      );
      if (Array.isArray(r.items)) {
        for (const item of r.items) {
          await client.query(
            `INSERT INTO report_items(report_id,activityNumber,programTitle,activityTitle,indicatorType,managerLevel,supervisorLevel,startDate,endDate,plannedProgress,actualProgress,documents,attachments,failureReasons,previousDeviation,previousResult,managerVerifiedProgress,managerVerificationDate,managerResult,managerComment,vpDecision,vpComment,deviationCalculated) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23)`,
            [
              r.id,
              item.activityNumber || null,
              item.programTitle || null,
              item.activityTitle || null,
              item.indicatorType || null,
              item.managerLevel || null,
              item.supervisorLevel || null,
              item.startDate || null,
              item.endDate || null,
              item.plannedProgress || null,
              item.actualProgress || null,
              item.documents || null,
              item.attachments || [],
              item.failureReasons || null,
              item.previousDeviation || null,
              item.previousResult || null,
              item.managerVerifiedProgress || null,
              item.managerVerificationDate || null,
              item.managerResult || null,
              item.managerComment || null,
              item.vpDecision || null,
              item.vpComment || null,
              item.deviationCalculated || null
            ]
          );
        }
      }
    }

    for (const n of data.notifications || []) {
      await client.query(
        `INSERT INTO notifications(id,targetRole,targetDivision,username,message,timestamp,read,type) VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,
        [n.id, n.targetRole || null, n.targetDivision || null, n.username || null, n.message || null, n.timestamp || null, n.read || false, n.type || 'INFO']
      );
    }

    await client.query('COMMIT');
    return true;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export default pool;
