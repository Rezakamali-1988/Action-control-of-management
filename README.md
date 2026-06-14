# Action-control-of-management
a software could evaluate tasks in organization
<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

# سامانه کنترل پیشرفت اقدامات

این پروژه شامل یک برنامه React/Vite با بک‌اند Express و پشتیبانی از PostgreSQL است.

## پیش‌نیازها

- Node.js نصب شده
- PostgreSQL محلی یا کانتینری
- Docker (اختیاری، اما برای راه‌اندازی استاندارد پیشنهاد می‌شود)

## راه‌اندازی گام‌به‌گام (Local)

1. از پوشه پروژه وارد شوید:

```bash
cd "c:\\Users\\Alif\\Downloads\\سامانه-کنترل-پیشرفت-اقدامات(4)"
```

2. بسته‌های npm را نصب کنید:

```bash
npm install
```

3. یک فایل `.env` در ریشه پروژه بسازید و متغیر اتصال به دیتابیس را اضافه کنید:

```bash
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/action_progress
```

4. PostgreSQL را اجرا کرده و یک دیتابیس به نام `action_progress` بسازید.

5. سرور را با حالت توسعه اجرا کنید:

```bash
npm run dev
```

6. اپلیکیشن را در مرورگر باز کنید:

```text
http://localhost:3000
```

> در اولین اجرای برنامه، سرور `data/db.json` را به جدول‌های نرمال‌شده PostgreSQL منتقل می‌کند و ساختار برنامه را مطابق مدل JSON حفظ می‌کند.

## ساختار دیتابیس

این پروژه یک مدل نرمال‌شده در PostgreSQL استفاده می‌کند که مستقیماً با مدل JSON موجود در `data/db.json` هماهنگ است:

- `users`
- `departments`
- `planning`
- `planning_monthly_targets`
- `reports`
- `report_items`
- `notifications`

## اجرای برنامه با Docker (پیشنهاد شده)

1. کانتینرها را بسازید و راه‌اندازی کنید:

```bash
npm run docker:up
```

2. پس از راه‌اندازی، برنامه در آدرس زیر قابل دسترسی است:

```text
http://localhost:3000
```

3. برای خاموش کردن و حذف کانتینرها و داده‌های Postgres:

```bash
npm run docker:down
```

## اجرای تولیدی (روش دوم: build)

این روش برای اجرای اپ در حالتی است که می‌خواهی برنامه را تولیدی اجرا کنی و از کدهای توسعه‌ای `npm run dev` استفاده نکنی.

1. ابتدا فایل‌های پروژه را بیلد (ساخت) کن:

```bash
npm run build
```

2. سپس سرور را با حالت production اجرا کن:

```bash
npm run start:prod
```

3. در مرورگر باز کن:

```text
http://localhost:3000
```

> توجه: این روش از `dist/server.cjs` استفاده می‌کند و برای اجرای دائم یا استقرار روی سرور مناسب‌تر است.

## نکات مهم

- اگر از Docker استفاده می‌کنید، `docker-compose.yml` به‌صورت پیش‌فرض PostgreSQL را با نام کاربری `postgres` و رمز عبور `postgres` روی پورت `5432` اجرا می‌کند.
- اگر بدون Docker کار می‌کنید، مطمئن شوید که `DATABASE_URL` به درستی به دیتابیس محلی PostgreSQL اشاره می‌کند.
- داده‌های اولیه از `data/db.json` به صورت خودکار به جداول نرمال‌شده منتقل می‌شوند.

## راهنمای سریع خطاها

- اگر `DATABASE_URL` تنظیم نشده باشد، سرور خطا خواهد داد.
- اگر PostgreSQL در پورت `5432` موجود نباشد، یا باید پورت را تغییر دهید یا از Docker استفاده کنید.
- در صورت نیاز به بازخوانی کامل داده، داده‌های قبلی Postgres را پاک کنید و سرور را دوباره اجرا کنید تا مهاجرت مجدد انجام شود.
