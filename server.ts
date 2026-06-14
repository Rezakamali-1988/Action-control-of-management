import express from 'express';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { initDB, readDb, writeDb } from './db';

const app = express();
const PORT = process.env.PORT ? parseInt(process.env.PORT) : 3000;

// Middleware
app.use(express.json());

function normalizeMonthlyTargets(targets: any) {
  const normalized: Record<string, number> = {};
  for (let i = 1; i <= 12; i++) {
    normalized[i.toString()] = 0;
  }
  if (targets && typeof targets === 'object') {
    for (const rawKey of Object.keys(targets)) {
      const month = Number(rawKey);
      if (!Number.isNaN(month) && month >= 1 && month <= 12) {
        normalized[month.toString()] = Number(targets[rawKey]) || 0;
      }
    }
  }
  return normalized;
}

// Persistence now provided by `db.ts` (readDb / writeDb)

// -------------------------------------------------------------
// API Endpoints
// -------------------------------------------------------------

// -- Auth --
app.post('/api/auth/login', async (req, res) => {
  const { username, password } = req.body;
  const db = await readDb();
  const user = db.users.find(
    (u: any) => u.username.toLowerCase() === username.toLowerCase() && u.password === password
  );

  if (!user) {
    return res.status(401).json({ error: 'نام کاربری یا رمز عبور اشتباه است.' });
  }

  // Hide password in response
  const { password: _, ...userWithoutPassword } = user;
  res.json(userWithoutPassword);
});

// -- Org Structure / Departments --
app.get('/api/departments', async (req, res) => {
  const db = await readDb();
  res.json(db.departments || []);
});

app.post('/api/departments', async (req, res) => {
  const newDept = req.body;
  const db = await readDb();
  
  if (!newDept.name) {
    return res.status(400).json({ error: 'نام معاونت/حوزه الزامی است.' });
  }

  if (db.departments && db.departments.some((d: any) => d.name.trim() === newDept.name.trim())) {
    return res.status(400).json({ error: 'این معاونت/حوزه از قبل تعریف شده است.' });
  }

  const maxId = db.departments ? db.departments.reduce((max: number, d: any) => {
    const num = parseInt(d.id.replace('dep_', ''));
    return isNaN(num) ? max : Math.max(max, num);
  }, 0) : 0;
  
  newDept.id = 'dep_' + (maxId + 1);
  if (!newDept.status) {
    newDept.status = 'ACTIVE';
  }

  if (!db.departments) {
    db.departments = [];
  }
  db.departments.push(newDept);
  await writeDb(db);

  // Add Notification
  db.notifications.push({
    id: 'not_dept_' + Date.now(),
    targetRole: 'admin',
    message: `بخش سازمانی جدید با نام "${newDept.name}" به ساختار اضافه شد.`,
    timestamp: new Date().toISOString(),
    read: false,
    type: 'INFO'
  });
  await writeDb(db);

  res.status(201).json(newDept);
});

app.post('/api/departments/bulk', async (req, res) => {
  const { departments, mode } = req.body; // mode: 'overwrite' or 'merge'
  const db = await readDb();
  
  if (!Array.isArray(departments)) {
    return res.status(400).json({ error: 'ساختار آرایه ارسالی معتبر نیست.' });
  }

  for (const d of departments) {
    if (!d.name) {
      return res.status(400).json({ error: 'تمام ردیف‌ها باید دارای نام معتبر باشند.' });
    }
    if (!d.code) {
      d.code = 'UN';
    }
    if (!d.status) {
      d.status = 'ACTIVE';
    }
    if (!d.level) {
      d.level = 'vice-presidency';
    }
  }

  if (mode === 'overwrite') {
    db.departments = departments;
  } else {
    // Merge
    if (!db.departments) db.departments = [];
    departments.forEach((d: any) => {
      const idx = db.departments.findIndex((exist: any) => exist.name.trim() === d.name.trim() || (d.id && exist.id === d.id));
      if (idx > -1) {
        db.departments[idx] = { ...db.departments[idx], ...d };
      } else {
        const maxId = db.departments.reduce((max: number, current: any) => {
          const num = parseInt(current.id.replace('dep_', ''));
          return isNaN(num) ? max : Math.max(max, num);
        }, 0);
        d.id = d.id || ('dep_' + (maxId + 1));
        db.departments.push(d);
      }
    });
  }

  await writeDb(db);

  // Notify admin
  db.notifications.push({
    id: 'not_dept_bulk_' + Date.now(),
    targetRole: 'admin',
    message: `بارگذاری گروهی ساختار سازمانی انجام شد. تعداد کل دپارتمان‌ها: ${db.departments.length}`,
    timestamp: new Date().toISOString(),
    read: false,
    type: 'INFO'
  });
  await writeDb(db);

  res.json({ success: true, count: db.departments.length });
});

app.put('/api/departments/:id', async (req, res) => {
  const { id } = req.params;
  const updatedData = req.body;
  const db = await readDb();

  if (!db.departments) {
    db.departments = [];
  }

  const index = db.departments.findIndex((d: any) => d.id === id);
  if (index === -1) {
    return res.status(404).json({ error: 'بخش سازمانی مورد نظر یافت نشد.' });
  }

  if (
    updatedData.name &&
    db.departments.some((d: any) => d.id !== id && d.name.trim() === updatedData.name.trim())
  ) {
    return res.status(400).json({ error: 'امکان تعریف نام تکراری برای بخش سازمانی وجود ندارد.' });
  }

  db.departments[index] = { ...db.departments[index], ...updatedData };
  await writeDb(db);
  res.json(db.departments[index]);
});

app.delete('/api/departments/:id', async (req, res) => {
  const { id } = req.params;
  const db = await readDb();

  if (!db.departments) {
    return res.status(404).json({ error: 'بخش سازمانی یافت نشد.' });
  }

  const index = db.departments.findIndex((d: any) => d.id === id);
  if (index === -1) {
    return res.status(404).json({ error: 'بخش سازمانی یافت نشد.' });
  }

  const deptToDelete = db.departments[index];

  // We should prevent deletion if other departments set this as parentId
  const childCount = db.departments.filter((d: any) => d.parentId === id).length;
  if (childCount > 0) {
    return res.status(400).json({
      error: `امکان حذف این بخش وجود ندارد. این حوزه دارای ${childCount} زیرمجموعه فعال در چارت سازمانی است. ابتدا زیرمجموعه‌ها را حذف یا ویرایش کنید.`
    });
  }

  // We should prevent deletion of departments if there are active plans or users using it
  const planCount = db.planning ? db.planning.filter((p: any) => p.division === deptToDelete.name && p.status !== 'DELETED').length : 0;
  const userCount = db.users ? db.users.filter((u: any) => u.division === deptToDelete.name).length : 0;
  
  if (planCount > 0 || userCount > 0) {
    return res.status(400).json({ 
      error: `امکان حذف این بخش وجود ندارد. این حوزه دارای ${userCount} کاربر فعال و ${planCount} بند اقدام مصوب سالیانه است.` 
    });
  }

  db.departments = db.departments.filter((d: any) => d.id !== id);
  await writeDb(db);
  res.json({ success: true });
});

// -- Users (Admin Only) --
app.get('/api/users', async (req, res) => {
  const db = await readDb();
  res.json(db.users);
});

app.post('/api/users', async (req, res) => {
  const newUser = req.body;
  const db = await readDb();
  
  if (db.users.some((u: any) => u.username.toLowerCase() === newUser.username.toLowerCase())) {
    return res.status(400).json({ error: 'نام کاربری از قبل وجود دارد.' });
  }

  newUser.id = 'u_' + (db.users.length + 1) + '_' + Math.floor(Math.random() * 1000);
  db.users.push(newUser);
  await writeDb(db);

  // Add Notification
  db.notifications.push({
    id: 'not_' + Date.now(),
    targetRole: 'admin',
    message: `کاربر جدید با نام "${newUser.name}" تعریف شد.`,
    timestamp: new Date().toISOString(),
    read: false,
    type: 'INFO'
  });
  await writeDb(db);

  res.status(201).json(newUser);
});

app.put('/api/users/:id', async (req, res) => {
  const { id } = req.params;
  const updatedData = req.body;
  const db = await readDb();

  const index = db.users.findIndex((u: any) => u.id === id);
  if (index === -1) {
    return res.status(404).json({ error: 'کاربر یافت نشد.' });
  }

  // Make sure username isn't taken by others
  if (
    updatedData.username &&
    db.users.some((u: any) => u.id !== id && u.username.toLowerCase() === updatedData.username.toLowerCase())
  ) {
    return res.status(400).json({ error: 'نام کاربری انتخاب شده تکراری است.' });
  }

  db.users[index] = { ...db.users[index], ...updatedData };
  await writeDb(db);
  res.json(db.users[index]);
});

app.delete('/api/users/:id', async (req, res) => {
  const { id } = req.params;
  const db = await readDb();

  const user = db.users.find((u: any) => u.id === id);
  if (!user) {
    return res.status(404).json({ error: 'کاربر یافت نشد.' });
  }

  if (user.username === 'admin') {
    return res.status(400).json({ error: 'امکان حذف کاربر ادمین اصلی وجود ندارد.' });
  }

  db.users = db.users.filter((u: any) => u.id !== id);
  await writeDb(db);
  res.json({ success: true });
});

// -- Planning Database --
app.get('/api/planning', async (req, res) => {
  const db = await readDb();
  res.json(db.planning);
});

app.post('/api/planning', async (req, res) => {
  const newItem = req.body;
  const db = await readDb();

  // Find next numerical ID
  const maxId = db.planning.reduce((max: number, item: any) => (item.id > max ? item.id : max), 0);
  newItem.id = maxId + 1;
  newItem.status = 'ACTIVE';

  db.planning.push(newItem);

  // Notify Planner
  db.notifications.push({
    id: 'not_plan_' + Date.now(),
    targetRole: 'planner',
    message: `فعالیت جدید با کد فعالیت "${newItem.activityNumber}" برای حوزه "${newItem.division}" تعریف شد.`,
    timestamp: new Date().toISOString(),
    read: false,
    type: 'INFO'
  });

  // Notify VP
  db.notifications.push({
    id: 'not_plan_vp_' + Date.now(),
    targetRole: 'vp',
    message: `یک بند اقدام جدید با کد "${newItem.activityNumber}" به حوزه زیرمجموعه "${newItem.division}" ابلاغ گردید.`,
    timestamp: new Date().toISOString(),
    read: false,
    type: 'INFO'
  });

  // Notify Expert
  db.notifications.push({
    id: 'not_plan_exp_' + Date.now(),
    targetRole: 'expert',
    targetDivision: newItem.division,
    message: `اقدام فیزیکی جدید با کد فعالیت "${newItem.activityNumber}" با وزن ${newItem.weight} به کارتابل حوزه شما واگذار شد.`,
    timestamp: new Date().toISOString(),
    read: false,
    type: 'INFO'
  });

  await writeDb(db);

  res.status(201).json(newItem);
});

// Update Planning (Editing standard fields OR proposing Delete/Suspend/New End Date)
app.put('/api/planning/:id', async (req, res) => {
  const { id } = req.params;
  const updateData = req.body;
  const db = await readDb();

  const index = db.planning.findIndex((p: any) => p.id === parseInt(id));
  if (index === -1) {
    return res.status(404).json({ error: 'برنامه یافت نشد.' });
  }

  const oldItem = db.planning[index];
  
  // If requesting deletion, suspension, or postponed dates, trigger VP review workflow
  if (updateData.status && ['DELETE_REQUESTED', 'SUSPEND_REQUESTED', 'DATE_CHANGE_REQUESTED'].includes(updateData.status)) {
    let actionWord = '';
    if (updateData.status === 'DELETE_REQUESTED') actionWord = 'حذف';
    if (updateData.status === 'SUSPEND_REQUESTED') actionWord = 'تعلیق';
    if (updateData.status === 'DATE_CHANGE_REQUESTED') actionWord = 'تمدید تاریخ اتمام';

    // Notify VP
    db.notifications.push({
      id: 'not_request_' + Date.now(),
      targetRole: 'vp',
      message: `درخواست ${actionWord} برای فعالیت "${oldItem.activityNumber}" به علت: "${updateData.requestReason || 'ذکر نشده'}" ثبت شد. نیازمند تأیید نهایی معاونت.`,
      timestamp: new Date().toISOString(),
      read: false,
      type: 'ACTION'
    });

    // Notify Planner
    db.notifications.push({
      id: 'not_request_pl_' + Date.now(),
      targetRole: 'planner',
      message: `کارشناس حوزه درخواست ${actionWord} برای فعالیت "${oldItem.activityNumber}" با علت "${updateData.requestReason || 'ذکر نشده'}" صادر نمود. در انتظار پاسخ معاونت ارشد.`,
      timestamp: new Date().toISOString(),
      read: false,
      type: 'INFO'
    });
  }

  db.planning[index] = { ...db.planning[index], ...updateData };
  await writeDb(db);
  res.json(db.planning[index]);
});

// Bulk Import Planning Items
app.post('/api/planning/bulk', async (req, res) => {
  const items = req.body;
  if (!Array.isArray(items)) {
    return res.status(400).json({ error: 'دیتا ارسالی معتبر نیست.' });
  }

  const db = await readDb();
  let maxId = db.planning.reduce((max: number, item: any) => (item.id > max ? item.id : max), 0);

  const importedList = items.map((item: any) => {
    maxId++;
    return {
      id: maxId,
      year: Number(item.year) || 1405,
      goalType: String(item.goalType || 'سایر اهداف'),
      goalTitle: String(item.goalTitle || 'عناوین عمومی'),
      programTitle: String(item.programTitle || 'عنوان پروژه عمومی'),
      programNumber: String(item.programNumber || '9999'),
      activityTitle: String(item.activityTitle || 'فعالیت وارد شده'),
      activityNumber: String(item.activityNumber || `9999/${maxId}`),
      indicatorType: String(item.indicatorType || 'PERCENT'),
      weight: Number(item.weight) || 10,
      division: String(item.division || 'معاونت بهره‌برداری'),
      managerLevel: String(item.managerLevel || 'مدیریت واحد'),
      supervisorLevel: String(item.supervisorLevel || 'سرپرست مربوطه'),
      startDate: String(item.startDate || '1405-01-01'),
      endDate: String(item.endDate || '1405-12-29'),
      monthlyTargets: normalizeMonthlyTargets(item.monthlyTargets),
      status: 'ACTIVE'
    };
  });

  db.planning.push(...importedList);
  
  db.notifications.push({
    id: 'bulk_not_' + Date.now(),
    targetRole: 'planner',
    message: `${importedList.length} فعالیت جدید از طریق فایل اکسل با موفقیت به پایگاه برنامه‌ریزی افزوده شد.`,
    timestamp: new Date().toISOString(),
    read: false,
    type: 'INFO'
  });

  try {
    await writeDb(db);
    res.status(201).json({ success: true, count: importedList.length });
  } catch (err: any) {
    console.error('Bulk planning import failed:', err);
    res.status(500).json({ error: 'ثبت دسته‌ای برنامه‌ها در پایگاه داده با شکست مواجه شد.' });
  }
});

// VP decision on status changes
app.post('/api/planning/approve-request', async (req, res) => {
  const { id, approved, action, reason } = req.body; // action: delete, suspend, date_change
  const db = await readDb();

  const index = db.planning.findIndex((p: any) => p.id === parseInt(id));
  if (index === -1) {
    return res.status(404).json({ error: 'برنامه یافت نشد.' });
  }

  const pItem = db.planning[index];

  if (approved) {
    if (action === 'delete') {
      pItem.status = 'DELETED';
    } else if (action === 'suspend') {
      pItem.status = 'SUSPENDED';
    } else if (action === 'date_change' && pItem.newProposedEndDate) {
      pItem.endDate = pItem.newProposedEndDate;
      pItem.status = 'ACTIVE';
    }
    
    db.notifications.push({
      id: 'not_vp_yes_' + Date.now(),
      targetRole: 'planner',
      message: `معاونت محترم با ${action === 'delete' ? 'حذف' : action === 'suspend' ? 'تعلیق' : 'تغییر تاریخ اتمام'} فعالیت "${pItem.activityNumber}" موافقت کرد.`,
      timestamp: new Date().toISOString(),
      read: false,
      type: 'INFO'
    });

    db.notifications.push({
      id: 'not_vp_yes_exp_' + Date.now(),
      targetRole: 'expert',
      targetDivision: pItem.division,
      message: `با درخواست ${action === 'delete' ? 'حذف' : action === 'suspend' ? 'تعلیق' : 'تغییر تاریخ اتمام'} فعالیت "${pItem.activityNumber}" شما توسط مقام معاونت موافقت گردید.`,
      timestamp: new Date().toISOString(),
      read: false,
      type: 'INFO'
    });
  } else {
    // Rejected, revert status back to ACTIVE
    pItem.status = 'ACTIVE';

    db.notifications.push({
      id: 'not_vp_no_' + Date.now(),
      targetRole: 'planner',
      message: `هشدار: معاونت با درخواست ${action === 'delete' ? 'حذف' : action === 'suspend' ? 'تعلیق' : 'تغییر تاریخ اتمام'} فعالیت "${pItem.activityNumber}" مخالفت نمود! دلیل: "${reason || 'ذکر نشده'}".`,
      timestamp: new Date().toISOString(),
      read: false,
      type: 'ALERT'
    });

    db.notifications.push({
      id: 'not_vp_no_exp_' + Date.now(),
      targetRole: 'expert',
      targetDivision: pItem.division,
      message: `مخالفت نهایی: معاونت ارشد با درخواست ${action === 'delete' ? 'حذف' : action === 'suspend' ? 'تعلیق' : 'تغییر تاریخ اتمام'} فعالیت "${pItem.activityNumber}" شما مخالفت نمود. علت: "${reason || 'ذکر نشده'}".`,
      timestamp: new Date().toISOString(),
      read: false,
      type: 'ALERT'
    });
  }

  await writeDb(db);
  res.json({ success: true, item: pItem });
});

// -- Reports API --
// Fetch active reports
app.get('/api/reports', async (req, res) => {
  const { division, year, month } = req.query;
  const db = await readDb();
  let filtered = db.reports;

  if (division) filtered = filtered.filter((r: any) => r.division === division);
  if (year) filtered = filtered.filter((r: any) => r.year === parseInt(year as string));
  if (month) filtered = filtered.filter((r: any) => r.month === parseInt(month as string));

  res.json(filtered);
});

// Generate or fetch draft for a month

app.get('/api/reports/get-or-create', async (req, res) => {
  const { division, year, month } = req.query;
  if (!division || !year || !month) {
    return res.status(400).json({ error: 'حوزه، سال و ماه الزامی هستند.' });
  }

  const mNum = parseInt(month as string);
  const yNum = parseInt(year as string);
  const divStr = division as string;

  const db = await readDb();
  
  // Try to find existing report
  let report = db.reports.find(
    (r: any) => r.division === divStr && r.year === yNum && r.month === mNum
  );

  if (report) {
    return res.json(report);
  }

  // Otherwise, craft a blank raw/draft report dynamically!
  const allActivePlans = db.planning.filter((p: any) => p.status === 'ACTIVE');
  const pastReports = db.reports.filter((r: any) => r.division === divStr && r.year === yNum && r.month < mNum);

  const reportItems: any[] = [];

  // Filter planning items for this division and currently targeted for this month
  const currentMonthPlans = allActivePlans.filter(
    (p: any) => p.division === divStr && p.monthlyTargets && p.monthlyTargets[mNum.toString()] > 0
  );

  // Group to keep track of activity numbers
  const activitySet = new Set(currentMonthPlans.map((p: any) => p.activityNumber));

  // Add current active plans
  currentMonthPlans.forEach((plan: any) => {
    // Look up previous results for this item from previous month (i.e. month - 1)
    let prevDeviation = 0;
    let prevResult = '';
    
    // Scan past reports descending to get the latest completed evaluation
    const sortedPastReports = [...pastReports].sort((a: any, b: any) => b.month - a.month);
    for (const r of sortedPastReports) {
      const match = r.items.find((item: any) => item.activityNumber === plan.activityNumber);
      if (match) {
        prevDeviation = match.deviationCalculated !== undefined ? match.deviationCalculated : (match.actualProgress - match.plannedProgress);
        prevResult = match.managerResult === 'HAS_DEVIATION' ? 'دارای انحراف' : (match.managerResult === 'NO_DEVIATION' ? 'بدون انحراف' : 'مذاکره با معاونت');
        if (match.vpDecision === 'SUSPEND_AND_RE_REPORT') prevResult = 'معلق و گزارش مجدد';
        break;
      }
    }

    reportItems.push({
      activityNumber: plan.activityNumber,
      programTitle: plan.programTitle,
      activityTitle: plan.activityTitle,
      indicatorType: plan.indicatorType,
      managerLevel: plan.managerLevel,
      supervisorLevel: plan.supervisorLevel,
      startDate: plan.startDate,
      endDate: plan.endDate,
      plannedProgress: plan.monthlyTargets[mNum.toString()] || 0,
      actualProgress: 0,
      documents: '',
      attachments: [],
      failureReasons: '',
      previousDeviation: prevDeviation,
      previousResult: prevResult,
      managerVerifiedProgress: 0,
      managerVerificationDate: '',
      managerResult: '',
      managerComment: '',
      vpDecision: 'PENDING',
      vpComment: '',
      deviationCalculated: 0
    });
  });

  // Now, also auto-bring suspended items, or items with deviation in previous month!
  // "دقت شود که فعالیت های هر ماه و فعالیت هایی که مربوط به ماه های گذشته هستند و معلق شده اند و به این ماه منتقل شدند یا اینکه در ماه قبل انحراف داشتند هم در این ماه بیاید و دلیل انحراف ذکر شود"
  const pastDeviatedOrSuspendedItems: any[] = [];
  
  if (mNum > 1) {
    const prevMonthNum = mNum - 1;
    const prevMonthReport = db.reports.find(
      (r: any) => r.division === divStr && r.year === yNum && r.month === prevMonthNum
    );

    if (prevMonthReport) {
      prevMonthReport.items.forEach((item: any) => {
        const alreadyIn = activitySet.has(item.activityNumber);
        if (!alreadyIn) {
          // Check if it was marked as Having Deviation or Negotiated with VP or its status is Suspended in planning
          const planItem = db.planning.find((p: any) => p.activityNumber === item.activityNumber);
          const isSuspended = planItem && planItem.status === 'SUSPENDED';
          const hadDeviation = item.managerResult === 'HAS_DEVIATION' || item.managerResult === 'NEGOTIATE_WITH_VP' || item.vpDecision === 'SUSPEND_AND_RE_REPORT';

          if (isSuspended || hadDeviation) {
            pastDeviatedOrSuspendedItems.push({
              activityNumber: item.activityNumber,
              programTitle: item.programTitle,
              activityTitle: item.activityTitle + (isSuspended ? ' (معلق شده دوره قبل)' : ' (انحراف یافته دوره قبل)'),
              indicatorType: item.indicatorType,
              managerLevel: item.managerLevel,
              supervisorLevel: item.supervisorLevel,
              startDate: item.startDate,
              endDate: item.endDate,
              // In case it's carried over, target might be 0 in original month target, so let's default to the past target or current targets
              plannedProgress: planItem?.monthlyTargets[mNum.toString()] || item.plannedProgress,
              actualProgress: 0,
              documents: '',
              attachments: [],
              failureReasons: isSuspended ? 'تعلیق شده در فرآیند برنامه‌ریزی' : `انحراف در دوره قبل: (${item.actualProgress} واقعی در مقابل ${item.plannedProgress} فرضی)`,
              previousDeviation: item.deviationCalculated !== undefined ? item.deviationCalculated : (item.actualProgress - item.plannedProgress),
              previousResult: isSuspended ? 'معلق شده' : 'انحراف حل‌نشده',
              managerVerifiedProgress: 0,
              managerVerificationDate: '',
              managerResult: '',
              managerComment: '',
              vpDecision: 'PENDING',
              vpComment: '',
              deviationCalculated: 0
            });
            activitySet.add(item.activityNumber);
          }
        }
      });
    }
  }

  // Combine actions list
  const consolidatedItems = [...reportItems, ...pastDeviatedOrSuspendedItems];

  const newReport = {
    id: `rep_${yNum}_${mNum}_${divStr.replace(/\s+/g, '_')}`,
    division: divStr,
    year: yNum,
    month: mNum,
    status: 'DRAFT',
    items: consolidatedItems
  };

  res.json(newReport);
});

// Expert Save Draft or Submit to Planning Manager
app.post('/api/reports/submit', async (req, res) => {
  const { reportId, items, status, division, year, month } = req.body;
  if (!items || !division || !year || !month) {
    return res.status(400).json({ error: 'اطلاعات ارسالی کامل نیست.' });
  }

  const db = await readDb();
  let reportIndex = db.reports.findIndex((r: any) => r.id === reportId);

  const reportData = {
    id: reportId || `rep_${year}_${month}_${division.replace(/\s+/g, '_')}`,
    division,
    year: parseInt(year),
    month: parseInt(month),
    status: status || 'SUBMITTED',
    items,
    submittedAt: status === 'SUBMITTED' ? new Date().toISOString() : undefined
  };

  if (reportIndex !== -1) {
    db.reports[reportIndex] = { ...db.reports[reportIndex], ...reportData };
  } else {
    db.reports.push(reportData);
  }

  // Notify Planning Manager
  if (status === 'SUBMITTED') {
    db.notifications.push({
      id: 'not_sub_' + Date.now(),
      targetRole: 'planner',
      message: `گزارش اقدامات ماه ${month} توسط کارشناس حوزه "${division}" ارسال گردید. لطفاً اقدام به بررسی نمایید.`,
      timestamp: new Date().toISOString(),
      read: false,
      type: 'ACTION'
    });
  }

  await writeDb(db);
  res.json({ success: true, report: reportData });
});

// Planning Manager Verifies Progress
app.post('/api/reports/verify', async (req, res) => {
  const { reportId, items } = req.body;
  const db = await readDb();

  const reportIndex = db.reports.findIndex((r: any) => r.id === reportId);
  if (reportIndex === -1) {
    return res.status(404).json({ error: 'گزارش یافت نشد.' });
  }

  const report = db.reports[reportIndex];
  report.items = items;
  report.status = 'VERIFIED';
  report.verifiedAt = new Date().toISOString();

  // Create customized notifications for Vice President check
  const hasVpReviewRequired = items.some(
    (item: any) => item.managerResult === 'HAS_DEVIATION' || item.managerResult === 'NEGOTIATE_WITH_VP'
  );

  if (hasVpReviewRequired) {
    db.notifications.push({
      id: 'not_vp_check_' + Date.now(),
      targetRole: 'vp',
      message: `گزارش ماه ${report.month} برای حوزه "${report.division}" راستی‌آزمایی شد. مواردی دارای انحراف یا نیازمند مذاکره ثبت شده است. نیازمند تأیید نهایی معاونت.`,
      timestamp: new Date().toISOString(),
      read: false,
      type: 'ACTION'
    });
  }

  db.notifications.push({
    id: 'planner_verify_' + Date.now(),
    targetRole: 'planner',
    message: `راستی‌آزمایی گزارش ماه ${report.month} حوزه "${report.division}" با موفقیت ثبت شد.`,
    timestamp: new Date().toISOString(),
    read: false,
    type: 'INFO'
  });

  await writeDb(db);
  res.json({ success: true, report });
});

// VP Final Decision
app.post('/api/reports/vp-decision', async (req, res) => {
  const { reportId, items } = req.body;
  const db = await readDb();

  const reportIndex = db.reports.findIndex((r: any) => r.id === reportId);
  if (reportIndex === -1) {
    return res.status(404).json({ error: 'گزارش یافت نشد.' });
  }

  const report = db.reports[reportIndex];

  // Map VP final decisions and calculate deviation
  // Formula: Deviation = ((Actual Progress - Planned Progress) / Month Activities Count) * 100
  // Note: Standard subtraction is typically used, but we compute as requested:
  // "میزان انحراف این فعالیت از فرمول (( پیشرفت واقعی – پیشرفت برنامه ریزی شده ) / تعداد فعالیت های ماه ) * 100 محاسبه میشود"
  const mActivitiesCount = items.length || 1;

  const processedItems = items.map((item: any) => {
    let dev = 0;
    if (item.vpDecision === 'HAS_DEVIATION') {
      const realProg = Number(item.managerVerifiedProgress) || 0;
      const planProg = Number(item.plannedProgress) || 0;
      dev = ((realProg - planProg) / mActivitiesCount) * 100;
    } else {
      dev = 0; // If marked as no deviation or suspended, count as neutral or custom
    }

    return {
      ...item,
      deviationCalculated: parseFloat(dev.toFixed(2))
    };
  });

  report.items = processedItems;
  report.status = 'COMPLETED';
  report.completedAt = new Date().toISOString();

  // Create notifications to planners and expert
  db.notifications.push({
    id: 'not_completed_' + Date.now(),
    targetRole: 'planner',
    message: `گزارش کار حوزه "${report.division}" با ثبت آرا و احکام نهایی معاونت بسته شد و به بایگانی ارسال گردید.`,
    timestamp: new Date().toISOString(),
    read: false,
    type: 'INFO'
  });

  db.notifications.push({
    id: 'not_completed_expert_' + Date.now(),
    targetRole: 'expert',
    targetDivision: report.division,
    message: `نتایج و ثبت نظرات نهایی معاونت پیرامون گزارش عملکرد عملکرد شما در ماه ${report.month} منتشر شد.`,
    timestamp: new Date().toISOString(),
    read: false,
    type: 'INFO'
  });

  await writeDb(db);
  res.json({ success: true, report });
});

// Notifications
app.get('/api/notifications', async (req, res) => {
  const db = await readDb();
  res.json(db.notifications);
});

app.post('/api/notifications/read', async (req, res) => {
  const { id } = req.body;
  const db = await readDb();
  const notification = db.notifications.find((n: any) => n.id === id);
  if (notification) {
    notification.read = true;
    await writeDb(db);
  }
  res.json({ success: true });
});

// Clear all notifications helper
app.post('/api/notifications/clear-all', async (req, res) => {
  const db = await readDb();
  db.notifications = db.notifications.map((n: any) => ({ ...n, read: true }));
  await writeDb(db);
  res.json({ success: true });
});

// -------------------------------------------------------------
// Vite and Static Assets
// -------------------------------------------------------------
async function startServer() {
  // Initialize normalized Postgres DB before accepting requests
  try {
    await initDB();
    console.log('Postgres normalized DB initialized.');
  } catch (err) {
    console.error('Failed to initialize DB:', err);
    process.exit(1);
  }
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', async (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server is running offline at http://localhost:${PORT}`);
  });
}

startServer();
