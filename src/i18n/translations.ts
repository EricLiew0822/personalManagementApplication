import React from "react";

export type AppLanguageCode = "en-MY" | "zh-CN" | "ms-MY";

type TranslationPair = {
  zh: string;
  ms: string;
};

/**
 * Centralized offline English -> Chinese (Simplified) & Bahasa Melayu dictionary.
 * Keys are canonical English UI strings; internal Firestore values are never altered.
 */
const PHRASES: Record<string, TranslationPair> = {
  // Navigation, Shell & Top Bar
  Home: { zh: "首页", ms: "Utama" },
  Today: { zh: "今天", ms: "Hari ini" },
  Tasks: { zh: "任务", ms: "Tugasan" },
  Money: { zh: "财务", ms: "Kewangan" },
  Health: { zh: "健康", ms: "Kesihatan" },
  Profile: { zh: "个人资料", ms: "Profil" },
  Settings: { zh: "设置", ms: "Tetapan" },
  About: { zh: "关于", ms: "Tentang" },
  Back: { zh: "返回", ms: "Kembali" },
  Create: { zh: "新建", ms: "Cipta" },
  "Quick create": { zh: "快速新建", ms: "Cipta pantas" },
  "Search tasks, money, health...": {
    zh: "搜索任务、财务、健康...",
    ms: "Cari tugasan, kewangan, kesihatan...",
  },
  "Jump to any module, screen, or quick action...": {
    zh: "跳转到任意模块、页面或快捷操作...",
    ms: "Lompat ke mana-mana modul, skrin, atau tindakan pantas...",
  },
  "Log out": { zh: "退出登录", ms: "Log keluar" },
  "Personal hub": { zh: "个人中心", ms: "Hab peribadi" },
  "Personal hub (Home)": { zh: "个人中心（首页）", ms: "Hab peribadi (Utama)" },
  Overview: { zh: "概览", ms: "Ringkasan" },
  "Task Inbox": { zh: "任务收件箱", ms: "Peti Masuk Tugasan" },
  "Gemini Coach": { zh: "Gemini 教练", ms: "Jurulatih Gemini" },
  "Pinned modules": { zh: "常用模块", ms: "Modul disemat" },
  "Task workspace": { zh: "任务工作区", ms: "Ruang kerja tugasan" },
  "Task Management workspace": {
    zh: "任务管理工作区",
    ms: "Ruang kerja Pengurusan Tugasan",
  },
  "Money dashboard": { zh: "财务仪表盘", ms: "Papan pemuka kewangan" },
  "Today's health": { zh: "今日健康", ms: "Kesihatan hari ini" },
  "Firebase & Gemini active": {
    zh: "Firebase 与 Gemini 已连接",
    ms: "Firebase & Gemini aktif",
  },
  "Tasks · Money · Health unified": {
    zh: "任务 · 财务 · 健康 一体化",
    ms: "Tugasan · Kewangan · Kesihatan disatukan",
  },
  "Unified overview across Tasks, Money & Health": {
    zh: "任务、财务与健康的统一总览",
    ms: "Ringkasan bersepadu Tugasan, Kewangan & Kesihatan",
  },
  "Projects, list, board, timeline & calendar": {
    zh: "项目、列表、看板、时间线与日历",
    ms: "Projek, senarai, papan, garis masa & kalendar",
  },
  "New task": { zh: "新建任务", ms: "Tugasan baharu" },
  "Create new task": { zh: "创建新任务", ms: "Cipta tugasan baharu" },
  "Add to Task Management": {
    zh: "添加到任务管理",
    ms: "Tambah ke Pengurusan Tugasan",
  },
  "Add a task to your active project": {
    zh: "添加任务到当前项目",
    ms: "Tambah tugasan ke projek aktif anda",
  },
  "Add money transaction": { zh: "添加财务交易", ms: "Tambah transaksi kewangan" },
  "Log income or expense": { zh: "记录收入或支出", ms: "Rekod pendapatan atau perbelanjaan" },
  "Log income, expense, or transfer": {
    zh: "记录收入、支出或转账",
    ms: "Rekod pendapatan, perbelanjaan, atau pindahan",
  },
  "Log meal": { zh: "记录饮食", ms: "Rekod makanan" },
  "Track calories & macros": { zh: "记录热量与营养素", ms: "Jejak kalori & makro" },
  "Record food & macros": { zh: "记录食物与营养素", ms: "Rekod makanan & makro" },
  "Log workout": { zh: "记录锻炼", ms: "Rekod senaman" },
  "Log exercise": { zh: "记录运动", ms: "Rekod senaman" },
  "Record exercise session": { zh: "记录运动训练", ms: "Rekod sesi senaman" },
  "Record exercise & calories burned": {
    zh: "记录运动与消耗热量",
    ms: "Rekod senaman & kalori dibakar",
  },
  "Log sleep": { zh: "记录睡眠", ms: "Rekod tidur" },
  "Track overnight recovery": { zh: "记录夜间恢复", ms: "Jejak pemulihan semalaman" },
  "Log weight": { zh: "记录体重", ms: "Rekod berat" },
  "App settings": { zh: "应用设置", ms: "Tetapan aplikasi" },
  "Preferences & account configuration": {
    zh: "偏好与账号配置",
    ms: "Keutamaan & konfigurasi akaun",
  },
  "Account identity & session": {
    zh: "账号信息与会话",
    ms: "Identiti akaun & sesi",
  },

  // Common Actions & Statuses
  On: { zh: "开启", ms: "Aktif" },
  Off: { zh: "关闭", ms: "Mati" },
  Save: { zh: "保存", ms: "Simpan" },
  "Saving...": { zh: "保存中...", ms: "Menyimpan..." },
  "Saving…": { zh: "保存中…", ms: "Menyimpan…" },
  Cancel: { zh: "取消", ms: "Batal" },
  Close: { zh: "关闭", ms: "Tutup" },
  Delete: { zh: "删除", ms: "Padam" },
  "Deleting...": { zh: "删除中...", ms: "Memadam..." },
  Edit: { zh: "编辑", ms: "Sunting" },
  Add: { zh: "添加", ms: "Tambah" },
  New: { zh: "新建", ms: "Baharu" },
  Select: { zh: "选择", ms: "Pilih" },
  All: { zh: "全部", ms: "Semua" },
  Custom: { zh: "自定义", ms: "Tersuai" },
  Default: { zh: "默认", ms: "Lalai" },
  "Clear filters": { zh: "清除筛选", ms: "Kosongkan penapis" },
  "Loading...": { zh: "加载中...", ms: "Memuatkan..." },
  Done: { zh: "完成", ms: "Selesai" },
  Confirm: { zh: "确认", ms: "Sahkan" },
  Share: { zh: "分享", ms: "Kongsi" },
  Filter: { zh: "筛选", ms: "Tapis" },
  Sort: { zh: "排序", ms: "Susun" },
  Search: { zh: "搜索", ms: "Cari" },
  Version: { zh: "版本", ms: "Versi" },
  Application: { zh: "应用程序", ms: "Aplikasi" },

  // Settings Screen & Modals
  Preferences: { zh: "偏好设置", ms: "Keutamaan" },
  "Choose how your personal workspace looks and behaves.": {
    zh: "自定义个人工作空间的外观与使用方式。",
    ms: "Pilih rupa dan kelakuan ruang kerja peribadi anda.",
  },
  Appearance: { zh: "外观", ms: "Penampilan" },
  "Dark mode": { zh: "深色模式", ms: "Mod gelap" },
  "Dark appearance is active": {
    zh: "深色外观已启用",
    ms: "Penampilan gelap sedang aktif",
  },
  "Light appearance is active": {
    zh: "浅色外观已启用",
    ms: "Penampilan cerah sedang aktif",
  },
  Notifications: { zh: "通知提醒", ms: "Pemberitahuan" },
  "Task reminders": { zh: "任务提醒", ms: "Peringatan tugasan" },
  "Health reminders": { zh: "健康提醒", ms: "Peringatan kesihatan" },
  "Regional preferences": { zh: "区域偏好", ms: "Keutamaan serantau" },
  Language: { zh: "语言", ms: "Bahasa" },
  Currency: { zh: "货币", ms: "Mata wang" },
  Units: { zh: "单位", ms: "Unit" },
  "Reset regional defaults": {
    zh: "恢复默认区域设置",
    ms: "Tetap semula lalai serantau",
  },
  "Loading task reminder status...": {
    zh: "正在加载任务提醒状态...",
    ms: "Memuatkan status peringatan tugasan...",
  },
  "Enabled · In-app Inbox alerts active (push on mobile)": {
    zh: "已开启 · 网页端显示收件箱提醒（手机端支持推送）",
    ms: "Aktif · Makluman Peti Masuk dalam aplikasi aktif (notifikasi tolak di telefon)",
  },
  "Off · Tap to enable task & Inbox alerts": {
    zh: "已关闭 · 点击开启任务与收件箱提醒",
    ms: "Mati · Ketik untuk aktifkan makluman tugasan & Peti Masuk",
  },
  "Blocked in device settings · Tap to manage": {
    zh: "设备设置中已禁用 · 点击管理",
    ms: "Disekat dalam tetapan peranti · Ketik untuk urus",
  },
  "Enabled · Active for upcoming tasks & Inbox": {
    zh: "已开启 · 适用于即将到期的任务与收件箱",
    ms: "Aktif · Aktif untuk tugasan akan datang & Peti Masuk",
  },
  "Off · Tap to enable due-task and Inbox alerts": {
    zh: "已关闭 · 点击开启到期任务与收件箱提醒",
    ms: "Mati · Ketik untuk aktifkan makluman tugasan & Peti Masuk",
  },
  "Off · Tap to schedule a daily meal & workout reminder": {
    zh: "已关闭 · 点击设置每日饮食与运动提醒",
    ms: "Mati · Ketik untuk jadualkan peringatan makanan & senaman harian",
  },
  "Manage due-task notifications and Inbox alerts synced to your account.": {
    zh: "管理同步至您账号的到期任务通知和收件箱提醒。",
    ms: "Urus notifikasi tugasan dan makluman Peti Masuk yang disegerakkan ke akaun anda.",
  },
  "Enable task & Inbox alerts": {
    zh: "开启任务与收件箱提醒",
    ms: "Aktifkan makluman tugasan & Peti Masuk",
  },
  Permission: { zh: "权限状态", ms: "Kebenaran" },
  "Web browser (in-app Inbox)": {
    zh: "网页浏览器（应用内收件箱）",
    ms: "Pelayar web (Peti Masuk dalam aplikasi)",
  },
  Allowed: { zh: "已允许", ms: "Dibenarkan" },
  "Blocked in OS settings": {
    zh: "系统设置中已禁用",
    ms: "Disekat dalam tetapan peranti",
  },
  "Not requested yet": { zh: "尚未请求", ms: "Belum diminta" },
  "Scheduled reminders": { zh: "已安排的提醒", ms: "Peringatan dijadualkan" },
  "Send test alert": { zh: "发送测试提醒", ms: "Hantar makluman ujian" },
  "Open task Inbox": { zh: "打开任务收件箱", ms: "Buka Peti Masuk tugasan" },
  "Set your daily reminder time for meals, workouts, sleep, and check-ins.": {
    zh: "设置每日饮食、运动、睡眠与打卡的提醒时间。",
    ms: "Tetapkan masa peringatan harian untuk makanan, senaman, tidur, dan rekod harian.",
  },
  "Daily health reminder": { zh: "每日健康提醒", ms: "Peringatan kesihatan harian" },
  "No daily reminder scheduled": {
    zh: "未设置每日提醒",
    ms: "Tiada peringatan harian dijadualkan",
  },
  "Quick presets": { zh: "常用时间", ms: "Masa pantas" },
  "Custom time (24-hour HH:MM)": {
    zh: "自定义时间（24 小时制 HH:MM）",
    ms: "Masa tersuai (24 jam HH:MM)",
  },
  "Your reminder time is saved to Firebase and synced across devices; local notifications trigger on iOS and Android.": {
    zh: "提醒时间已保存至 Firebase 并跨设备同步；本地通知将在 iOS 和 Android 手机端触发。",
    ms: "Masa peringatan anda disimpan ke Firebase dan disegerakkan merentas peranti; notifikasi tempatan aktif pada iOS dan Android.",
  },
  "Open health goals": { zh: "打开健康目标", ms: "Buka matlamat kesihatan" },
  "Choose the display language for the workspace, dates, and number formatting.": {
    zh: "选择工作空间界面的显示语言、日期及数字格式。",
    ms: "Pilih bahasa paparan untuk ruang kerja, tarikh, dan format nombor.",
  },
  "Controls how amounts and prices are displayed across Money Management.": {
    zh: "控制财务管理中所有金额与价格的显示格式。",
    ms: "Mengawal cara jumlah dan harga dipaparkan dalam Pengurusan Kewangan.",
  },
  "Open money settings": { zh: "打开财务设置", ms: "Buka tetapan kewangan" },
  "Choose how body weight is displayed and entered in Health & Fitness.": {
    zh: "选择健康与健身中体重的显示和输入单位。",
    ms: "Pilih cara berat badan dipaparkan dan dimasukkan dalam Kesihatan & Kecergasan.",
  },
  "Malaysian Ringgit": { zh: "马来西亚林吉特", ms: "Ringgit Malaysia" },
  "US Dollar": { zh: "美元", ms: "Dolar AS" },
  "Singapore Dollar": { zh: "新加坡元", ms: "Dolar Singapura" },
  Euro: { zh: "欧元", ms: "Euro" },
  "British Pound": { zh: "英镑", ms: "Paun British" },
  Metric: { zh: "公制", ms: "Metrik" },
  Imperial: { zh: "英制", ms: "Imperial" },
  "Kilograms (kg)": { zh: "千克 (kg)", ms: "Kilogram (kg)" },
  "Pounds (lb)": { zh: "磅 (lb)", ms: "Paun (lb)" },
  "Task reminders turned off.": {
    zh: "任务提醒已关闭。",
    ms: "Peringatan tugasan dimatikan.",
  },
  "Daily health reminder turned off.": {
    zh: "每日健康提醒已关闭。",
    ms: "Peringatan kesihatan harian dimatikan.",
  },
  "Saved to your account. Live Inbox alerts are active on web; push notifications fire on iOS & Android.": {
    zh: "已保存到您的账号。网页端已启用实时收件箱提醒；推送通知将在 iOS 和 Android 触发。",
    ms: "Disimpan ke akaun anda. Makluman Peti Masuk aktif di web; notifikasi tolak berfungsi di iOS & Android.",
  },
  "Task reminders enabled. Scheduled alerts will sync with your due tasks.": {
    zh: "任务提醒已开启，定时通知将自动同步到您的到期任务。",
    ms: "Peringatan tugasan diaktifkan. Makluman dijadualkan akan disegerakkan dengan tugasan anda.",
  },
  "Regional preferences reset to English (MY), MYR, and Metric.": {
    zh: "区域偏好已恢复默认：English (Malaysia)、MYR 与公制。",
    ms: "Keutamaan serantau ditetapkan semula kepada English (MY), MYR, dan Metrik.",
  },

  // Home & About Screens
  "TODAY'S FOCUS": { zh: "今日焦点", ms: "FOKUS HARI INI" },
  "Make space for what matters most.": {
    zh: "把时间留给最重要的事。",
    ms: "Luangkan ruang untuk perkara yang paling penting.",
  },
  "Review your task plan first, then check the money and health signals that need attention.": {
    zh: "先查看您的任务计划，再关注需要留意的财务与健康动态。",
    ms: "Semak pelan tugasan anda dahulu, kemudian lihat isyarat kewangan dan kesihatan yang perlu diberi perhatian.",
  },
  "Open task workspace": { zh: "打开任务工作区", ms: "Buka ruang kerja tugasan" },
  "Your command center": { zh: "您的控制中心", ms: "Pusat kawalan anda" },
  "Plan work, review projects, and move your priorities forward.": {
    zh: "规划工作、查看项目并推进优先事项。",
    ms: "Rancang kerja, semak projek, dan gerakkan keutamaan anda.",
  },
  "See safe-to-spend guidance, accounts, bills, and forecasts.": {
    zh: "查看可安全消费额度、账户、账单与财务预测。",
    ms: "Lihat panduan belanja selamat, akaun, bil, dan ramalan.",
  },
  "Review your finances": { zh: "查看您的财务", ms: "Semak kewangan anda" },
  "Track your daily readiness, nutrition, movement, and recovery.": {
    zh: "记录每日身体状态、营养饮食、运动与恢复情况。",
    ms: "Jejak kesediaan harian, pemakanan, pergerakan, dan pemulihan anda.",
  },
  "View today's health": { zh: "查看今日健康", ms: "Lihat kesihatan hari ini" },
  "Quick actions": { zh: "快捷操作", ms: "Tindakan pantas" },
  Transaction: { zh: "记一笔", ms: "Transaksi" },
  "Personal Management": { zh: "个人管理", ms: "Pengurusan Peribadi" },
  "One place for the life you’re building.": {
    zh: "一站式管理您正在打造的生活。",
    ms: "Satu tempat untuk kehidupan yang sedang anda bina.",
  },
  "Plan meaningful work, make confident money decisions, and build healthier routines without switching between disconnected tools.": {
    zh: "无需在多个零散工具间切换，即可规划重要工作、明智理财并养成更健康的日常习惯。",
    ms: "Rancang kerja bermakna, buat keputusan kewangan dengan yakin, dan bina rutin lebih sihat tanpa bertukar antara alat berasingan.",
  },
  "What this app brings together": {
    zh: "本应用整合的功能",
    ms: "Apa yang disatukan aplikasi ini",
  },
  "Focused work": { zh: "专注工作", ms: "Kerja berfokus" },
  "Projects, planning, scheduling, and collaboration.": {
    zh: "项目、规划、日程安排与协作。",
    ms: "Projek, perancangan, penjadualan, dan kolaborasi.",
  },
  "Financial clarity": { zh: "财务清晰", ms: "Kejelasan kewangan" },
  "Accounts, spending, forecasts, investments, and debt.": {
    zh: "账户、支出、预测、投资与债务管理。",
    ms: "Akaun, perbelanjaan, ramalan, pelaburan, dan hutang.",
  },
  "Daily wellbeing": { zh: "每日健康", ms: "Kesejahteraan harian" },
  "Nutrition, activity, sleep, progress, and coaching.": {
    zh: "营养、活动、睡眠、进度与智能指导。",
    ms: "Pemakanan, aktiviti, tidur, kemajuan, dan bimbingan.",
  },

  // Profile Screen
  "My profile": { zh: "我的资料", ms: "Profil saya" },
  "Loading profile...": { zh: "正在加载个人资料...", ms: "Memuatkan profil..." },
  "Edit profile": { zh: "编辑资料", ms: "Sunting profil" },
  "Save changes": { zh: "保存更改", ms: "Simpan perubahan" },
  "Cancel editing": { zh: "取消编辑", ms: "Batal suntingan" },
  "Take profile photo": { zh: "拍摄头像照片", ms: "Ambil foto profil" },
  "Retake photo": { zh: "重新拍摄", ms: "Ambil semula foto" },
  "Display name": { zh: "显示名称", ms: "Nama paparan" },
  "Enter your display name": { zh: "请输入显示名称", ms: "Masukkan nama paparan anda" },
  Email: { zh: "电子邮箱", ms: "E-mel" },
  Phone: { zh: "电话号码", ms: "Telefon" },
  "Enter your phone number (e.g. +60123456789)": {
    zh: "请输入电话号码（例如 +60123456789）",
    ms: "Masukkan nombor telefon anda (cth. +60123456789)",
  },
  Gender: { zh: "性别", ms: "Jantina" },
  Male: { zh: "男", ms: "Lelaki" },
  Female: { zh: "女", ms: "Perempuan" },
  "Birth date": { zh: "出生日期", ms: "Tarikh lahir" },
  "Birth date (DD/MM/YYYY)": {
    zh: "出生日期（DD/MM/YYYY）",
    ms: "Tarikh lahir (DD/MM/YYYY)",
  },
  "Change photo": { zh: "更换头像", ms: "Tukar foto" },
  "My QR code": { zh: "我的二维码", ms: "Kod QR saya" },
  "My contact QR code": { zh: "我的联系二维码", ms: "Kod QR hubungan saya" },
  "Scan QR code": { zh: "扫描二维码", ms: "Imbas kod QR" },
  "Start scan again": { zh: "重新开始扫描", ms: "Mulakan imbasan semula" },
  "No QR code scanned yet.": { zh: "尚未扫描二维码。", ms: "Tiada kod QR diimbas lagi." },
  "Account": { zh: "账号", ms: "Akaun" },
  // Consistent module navigation
  "Back to Today": { zh: "返回今天", ms: "Kembali ke Hari Ini" },
  "Previous": { zh: "上一个", ms: "Sebelumnya" },
  "Next": { zh: "下一个", ms: "Seterusnya" },
  "Show month": { zh: "显示月份", ms: "Tunjuk bulan" },
  "Show week": { zh: "显示周", ms: "Tunjuk minggu" },
  "Allow notifications": { zh: "允许通知", ms: "Benarkan pemberitahuan" },
  "Allow": { zh: "允许", ms: "Benarkan" },
  "Open Settings": { zh: "打开设置", ms: "Buka Tetapan" },
  "Tasks, Health and Money alerts": { zh: "任务、健康和财务提醒", ms: "Amaran Tugasan, Kesihatan dan Kewangan" },
  "Blocked on this phone · Tasks, Health and Money alerts": { zh: "已在此手机上阻止 · 任务、健康和财务提醒", ms: "Disekat pada telefon ini · Amaran Tugasan, Kesihatan dan Kewangan" },
  "Add recurring bill": { zh: "添加定期账单", ms: "Tambah bil berulang" },
  "Dashboard report": { zh: "仪表板报告", ms: "Laporan papan pemuka" },
  "Add investment": { zh: "添加投资", ms: "Tambah pelaburan" },
  "Workouts library": { zh: "训练库", ms: "Pustaka senaman" },
  "Light mode": { zh: "浅色模式", ms: "Mod cerah" },
  "Switch module": { zh: "切换模块", ms: "Tukar modul" },
  "Switch to": { zh: "切换到", ms: "Tukar ke" },
  "Quick log": { zh: "快速记录", ms: "Log pantas" },
  "Add transaction": { zh: "添加交易", ms: "Tambah transaksi" },
  Activity: { zh: "动态", ms: "Aktiviti" },
  Plan: { zh: "规划", ms: "Rancang" },
  More: { zh: "更多", ms: "Lagi" },
  "Debt planner": { zh: "还债规划", ms: "Perancang hutang" },
  "Cash flow for the months ahead": { zh: "未来几个月的现金流", ms: "Aliran tunai untuk bulan-bulan akan datang" },
  "Bills, subscriptions and income": { zh: "账单、订阅和收入", ms: "Bil, langganan dan pendapatan" },
  "Pay-off strategy and timeline": { zh: "还款策略和时间表", ms: "Strategi dan jadual pembayaran" },
  "Spending trends and reports": { zh: "支出趋势和报告", ms: "Trend perbelanjaan dan laporan" },
  "Holdings and portfolio": { zh: "持仓和投资组合", ms: "Pegangan dan portfolio" },
  "Loans and credit balances": { zh: "贷款和信用余额", ms: "Pinjaman dan baki kredit" },
  "Money preferences": { zh: "财务偏好", ms: "Keutamaan kewangan" },
  // Account hub
  "Personal information": { zh: "个人信息", ms: "Maklumat peribadi" },
  Support: { zh: "支持", ms: "Sokongan" },
  "Color mode": { zh: "颜色模式", ms: "Mod warna" },
  Dark: { zh: "深色", ms: "Gelap" },
  Automatic: { zh: "自动", ms: "Automatik" },
  Light: { zh: "浅色", ms: "Cerah" },
  "More options": { zh: "更多选项", ms: "Lagi pilihan" },
  "Log out of your account?": { zh: "要退出您的账号吗？", ms: "Log keluar daripada akaun anda?" },
  "Are you sure you want to log out?": { zh: "确定要退出登录吗？", ms: "Adakah anda pasti mahu log keluar?" },

  // Task Management Module
  Inbox: { zh: "收件箱", ms: "Peti Masuk" },
  "My tasks": { zh: "我的任务", ms: "Tugasan saya" },
  Categories: { zh: "分类", ms: "Kategori" },
  Projects: { zh: "项目", ms: "Projek" },
  "Personal to-dos": { zh: "个人待办", ms: "Tugasan peribadi" },
  List: { zh: "列表", ms: "Senarai" },
  Board: { zh: "看板", ms: "Papan" },
  Timeline: { zh: "时间线", ms: "Garis masa" },
  Calendar: { zh: "日历", ms: "Kalendar" },
  Dashboard: { zh: "仪表盘", ms: "Papan pemuka" },
  Upcoming: { zh: "即将到期", ms: "Akan datang" },
  Overdue: { zh: "已逾期", ms: "Tertunggak" },
  Completed: { zh: "已完成", ms: "Selesai" },
  Pending: { zh: "待处理", ms: "Menunggu" },
  "In Progress": { zh: "进行中", ms: "Sedang berjalan" },
  "To do": { zh: "待办", ms: "Untuk dilakukan" },
  "Create task": { zh: "创建任务", ms: "Cipta tugasan" },
  "+ Create task": { zh: "+ 创建任务", ms: "+ Cipta tugasan" },
  "Create project": { zh: "创建项目", ms: "Cipta projek" },
  "+ Create project": { zh: "+ 创建项目", ms: "+ Cipta projek" },
  "New category": { zh: "新建分类", ms: "Kategori baharu" },
  "Find a project": { zh: "查找项目", ms: "Cari projek" },
  "Find a category": { zh: "查找分类", ms: "Cari kategori" },
  "Search tasks or projects": {
    zh: "搜索任务或项目",
    ms: "Cari tugasan atau projek",
  },
  Name: { zh: "名称", ms: "Nama" },
  Type: { zh: "类型", ms: "Jenis" },
  Members: { zh: "成员", ms: "Ahli" },
  Owner: { zh: "所有者", ms: "Pemilik" },
  Editor: { zh: "编辑者", ms: "Penyunting" },
  Commenter: { zh: "评论者", ms: "Pengulas" },
  Viewer: { zh: "查看者", ms: "Pelihat" },
  "View only": { zh: "仅查看", ms: "Lihat sahaja" },
  "Last modified": { zh: "最后修改", ms: "Terakhir diubah" },
  "Last updated": { zh: "最后更新", ms: "Terakhir dikemas kini" },
  Actions: { zh: "操作", ms: "Tindakan" },
  "Built-in": { zh: "系统内置", ms: "Bawaan" },
  "Built-in · Tap to use": {
    zh: "系统内置 · 点击使用",
    ms: "Bawaan · Ketik untuk guna",
  },
  "Loading categories...": {
    zh: "正在加载分类...",
    ms: "Memuatkan kategori...",
  },
  "No categories match your filter": {
    zh: "没有符合筛选条件的分类",
    ms: "Tiada kategori sepadan dengan penapis anda",
  },
  "No categories found": { zh: "未找到分类", ms: "Tiada kategori ditemui" },
  "Try a different keyword or reset your filters.": {
    zh: "请尝试其他关键词或重置筛选条件。",
    ms: "Cuba kata kunci lain atau tetapkan semula penapis anda.",
  },
  "Create your first custom category to organize tasks.": {
    zh: "创建您的第一个自定义分类以整理任务。",
    ms: "Cipta kategori tersuai pertama anda untuk menyusun tugasan.",
  },
  "Delete category": { zh: "删除分类", ms: "Padam kategori" },
  "Existing tasks will not be deleted, but this custom category will be permanently removed from your list.": {
    zh: "现有任务不会被删除，但此自定义分类将从列表中永久移除。",
    ms: "Tugasan sedia ada tidak akan dipadamkan, tetapi kategori tersuai ini akan dibuang secara kekal daripada senarai anda.",
  },
  Work: { zh: "工作", ms: "Kerja" },
  Personal: { zh: "个人", ms: "Peribadi" },
  Study: { zh: "学习", ms: "Pembelajaran" },
  "Default category for work and office tasks": {
    zh: "工作和办公任务的默认分类",
    ms: "Kategori lalai untuk tugasan kerja dan pejabat",
  },
  "Default category for personal errands and goals": {
    zh: "个人事务和目标的默认分类",
    ms: "Kategori lalai untuk urusan dan matlamat peribadi",
  },
  "Default category for assignments and learning": {
    zh: "作业和学习任务的默认分类",
    ms: "Kategori lalai untuk tugasan dan pembelajaran",
  },
  "Default category for fitness and health habits": {
    zh: "健身和健康习惯的默认分类",
    ms: "Kategori lalai untuk kecergasan dan tabiat kesihatan",
  },
  "Add task": { zh: "添加任务", ms: "Tambah tugasan" },
  "Add section": { zh: "添加分区", ms: "Tambah bahagian" },
  "Connect calendar": { zh: "连接日历", ms: "Sambung kalendar" },
  Priority: { zh: "优先级", ms: "Keutamaan" },
  High: { zh: "高", ms: "Tinggi" },
  Medium: { zh: "中", ms: "Sederhana" },
  Low: { zh: "低", ms: "Rendah" },
  Status: { zh: "状态", ms: "Status" },
  "Due date": { zh: "截止日期", ms: "Tarikh akhir" },
  Assignee: { zh: "负责人", ms: "Penerima tugas" },
  Description: { zh: "描述", ms: "Penerangan" },
  Subtasks: { zh: "子任务", ms: "Subtugasan" },
  Attachments: { zh: "附件", ms: "Lampiran" },
  Comments: { zh: "评论", ms: "Komen" },
  Category: { zh: "分类", ms: "Kategori" },
  Effort: { zh: "工作量", ms: "Usaha" },
  "Mark all read": { zh: "全部标为已读", ms: "Tanda semua dibaca" },
  "Clear inbox": { zh: "清空收件箱", ms: "Kosongkan peti masuk" },
  "No projects match your filter.": {
    zh: "没有符合筛选条件的项目。",
    ms: "Tiada projek sepadan dengan penapis anda.",
  },
  Joined: { zh: "已加入", ms: "Disertai" },

  // Money Management Module
  "Money Management": { zh: "财务管理", ms: "Pengurusan Kewangan" },
  "Money Management overview": {
    zh: "财务管理概览",
    ms: "Ringkasan Pengurusan Kewangan",
  },
  "Hub for balances, budgets & AI insights": {
    zh: "余额、预算与 AI 财务洞察中心",
    ms: "Hab baki, bajet & pandangan AI",
  },
  "Charts, cash flow, budgets & spending": {
    zh: "图表、现金流、预算与消费分析",
    ms: "Carta, aliran tunai, bajet & perbelanjaan",
  },
  Transactions: { zh: "交易记录", ms: "Transaksi" },
  "Transaction list": { zh: "交易列表", ms: "Senarai transaksi" },
  "Search and filter all transactions": {
    zh: "搜索并筛选所有交易",
    ms: "Cari dan tapis semua transaksi",
  },
  Accounts: { zh: "账户", ms: "Akaun" },
  "Money accounts": { zh: "资金账户", ms: "Akaun kewangan" },
  "Banks, e-wallets & balances": {
    zh: "银行、电子钱包与余额",
    ms: "Bank, e-Dompet & baki",
  },
  Recurring: { zh: "定期账单", ms: "Berulang" },
  "Planning & wealth": { zh: "规划与财富", ms: "Perancangan & kekayaan" },
  Forecast: { zh: "现金流预测", ms: "Ramalan" },
  "Money forecast": { zh: "财务预测", ms: "Ramalan kewangan" },
  "Cash flow forecast": { zh: "现金流预测", ms: "Ramalan aliran tunai" },
  "Expected balance": { zh: "预计余额", ms: "Baki dijangka" },
  Balance: { zh: "余额", ms: "Baki" },
  "Safety level": { zh: "安全线", ms: "Tahap keselamatan" },
  "Safe daily spending": { zh: "安全每日开销", ms: "Perbelanjaan harian selamat" },
  "Average daily spending": { zh: "平均每日开销", ms: "Purata perbelanjaan harian" },
  "Lowest day": { zh: "最低余额日", ms: "Hari terendah" },
  "Scheduled income (30 days)": { zh: "预计定期收入（30 天）", ms: "Pendapatan berjadual (30 hari)" },
  "Scheduled bills (30 days)": { zh: "预计定期账单（30 天）", ms: "Bil berjadual (30 hari)" },
  "Recurring items": { zh: "定期项目", ms: "Item berulang" },
  "Explain with AI": { zh: "AI 智能解读", ms: "Terangkan dengan AI" },
  "Projected cash flow & savings trajectory": {
    zh: "预计现金流与储蓄走势",
    ms: "Unjuran aliran tunai & simpanan",
  },
  Investments: { zh: "投资组合", ms: "Pelaburan" },
  "Investments portfolio": { zh: "投资组合", ms: "Portfolio pelaburan" },
  "Holdings, returns & valuation": {
    zh: "持仓、收益与估值",
    ms: "Pegangan, pulangan & penilaian",
  },
  "Debts & planner": { zh: "债务与还款计划", ms: "Hutang & perancang" },
  "Debts & payoff planner": {
    zh: "债务与还清计划",
    ms: "Hutang & perancang bayaran",
  },
  "Track balances and repayment plans": {
    zh: "跟踪债务余额与还款计划",
    ms: "Jejak baki dan pelan pembayaran",
  },
  "Money settings": { zh: "财务设置", ms: "Tetapan kewangan" },
  Income: { zh: "收入", ms: "Pendapatan" },
  Expense: { zh: "支出", ms: "Perbelanjaan" },
  Transfer: { zh: "转账", ms: "Pindahan" },
  "Net worth": { zh: "净资产", ms: "Nilai bersih" },
  "Cash & accounts": { zh: "现金与账户", ms: "Tunai & akaun" },
  Debts: { zh: "债务", ms: "Hutang" },
  "Market value": { zh: "市值", ms: "Nilai pasaran" },
  "Total cost": { zh: "总成本", ms: "Jumlah kos" },
  "AI assistant": { zh: "AI 助手", ms: "Pembantu AI" },
  "Price sources": { zh: "价格来源", ms: "Sumber harga" },
  "Performance test": { zh: "性能测试", ms: "Ujian prestasi" },
  "Safety level (RM)": { zh: "安全余额线", ms: "Tahap keselamatan" },
  "Your usual daily spending (RM)": {
    zh: "日常每日开销估计",
    ms: "Anggaran perbelanjaan harian biasa",
  },
  "Average daily spending (ADS)": {
    zh: "平均每日开销 (ADS)",
    ms: "Purata perbelanjaan harian (ADS)",
  },
  "Run performance test": { zh: "运行性能测试", ms: "Jalankan ujian prestasi" },
  "Running...": { zh: "运行中...", ms: "Sedang dijalankan..." },
  "Total balance": { zh: "总余额", ms: "Jumlah baki" },
  "Safe to spend": { zh: "安全可用额度", ms: "Selamat dibelanjakan" },
  "Recent transactions": { zh: "最近交易", ms: "Transaksi terkini" },
  "Upcoming bills": { zh: "即将到期账单", ms: "Bil akan datang" },
  "Add account": { zh: "添加账户", ms: "Tambah akaun" },
  "Add recurring": { zh: "添加定期项目", ms: "Tambah berulang" },
  "Add holding": { zh: "添加持仓", ms: "Tambah pegangan" },
  "Add debt": { zh: "添加债务", ms: "Tambah hutang" },
  "See all": { zh: "查看全部", ms: "Lihat semua" },

  // Health & Fitness Module
  "Health & Fitness": { zh: "健康与健身", ms: "Kesihatan & Kecergasan" },
  "Health — Today": { zh: "健康 — 今日", ms: "Kesihatan — Hari Ini" },
  "Calories, macros, steps & daily readiness": {
    zh: "热量、营养素、步数与每日状态",
    ms: "Kalori, makro, langkah & kesediaan harian",
  },
  Diary: { zh: "日记", ms: "Diari" },
  Workouts: { zh: "训练课程", ms: "Senaman" },
  "Video workouts": { zh: "视频训练", ms: "Senaman video" },
  "Workout video": { zh: "训练视频", ms: "Video senaman" },
  "Health video workouts": { zh: "健康视频训练", ms: "Video senaman kesihatan" },
  "Guided routines and workout library": {
    zh: "跟练计划与动作视频库",
    ms: "Rutin berpandu dan pustaka senaman",
  },
  Progress: { zh: "进度", ms: "Kemajuan" },
  Goals: { zh: "目标", ms: "Matlamat" },
  Coach: { zh: "教练", ms: "Jurulatih" },
  "AI Coach": { zh: "AI 教练", ms: "Jurulatih AI" },
  "Gemini health coach": {
    zh: "Gemini 健康教练",
    ms: "Jurulatih kesihatan Gemini",
  },
  "Personalized meal, workout & recovery guidance": {
    zh: "个性化饮食、训练与恢复建议",
    ms: "Panduan makanan, senaman & pemulihan diperibadikan",
  },
  "Add food": { zh: "添加食物", ms: "Tambah makanan" },
  Exercise: { zh: "运动", ms: "Senaman" },
  Meal: { zh: "餐食", ms: "Makanan" },
  Meals: { zh: "餐食", ms: "Makanan" },
  Sleep: { zh: "睡眠", ms: "Tidur" },
  Weight: { zh: "体重", ms: "Berat" },
  "Weight kg": { zh: "体重 kg", ms: "Berat kg" },
  "Weight lb": { zh: "体重 lb", ms: "Berat lb" },
  Breakfast: { zh: "早餐", ms: "Sarapan" },
  Lunch: { zh: "午餐", ms: "Makan tengah hari" },
  Dinner: { zh: "晚餐", ms: "Makan malam" },
  Snacks: { zh: "零食加餐", ms: "Snek" },
  "Main goal": { zh: "主要目标", ms: "Matlamat utama" },
  "Lose weight": { zh: "减重减脂", ms: "Turun berat badan" },
  "Build muscle": { zh: "增肌塑形", ms: "Bina otot" },
  "Improve fitness": { zh: "提升体能", ms: "Tingkatkan kecergasan" },
  "Stay healthy": { zh: "保持健康", ms: "Kekal sihat" },
  Nutrition: { zh: "营养摄入", ms: "Pemakanan" },
  "Training and recovery": { zh: "训练与恢复", ms: "Latihan dan pemulihan" },
  "Body weight": { zh: "体重", ms: "Berat badan" },
  Reminder: { zh: "提醒", ms: "Peringatan" },
  "Save goals": { zh: "保存目标", ms: "Simpan matlamat" },
  "Save weight": { zh: "保存体重", ms: "Simpan berat" },
  "Calories per day": { zh: "每日热量目标", ms: "Kalori sehari" },
  "Protein per day": { zh: "每日蛋白质目标", ms: "Protein sehari" },
  "Workouts per week": { zh: "每周训练次数", ms: "Senaman seminggu" },
  "Sleep per night": { zh: "每晚睡眠目标", ms: "Tidur semalam" },
  "Target weight (optional)": {
    zh: "目标体重（可选）",
    ms: "Berat sasaran (pilihan)",
  },
  "Or type it": { zh: "或手动输入", ms: "Atau taip sendiri" },
  "TODAY'S WEIGHT": { zh: "今日体重", ms: "BERAT HARI INI" },
  "No sleep logged": { zh: "尚未记录睡眠", ms: "Tiada rekod tidur" },
  "No weight logged": { zh: "尚未记录体重", ms: "Tiada rekod berat" },
  "No workouts logged": { zh: "尚未记录运动", ms: "Tiada rekod senaman" },
  "CALORIES · CONFIRMED MEALS": {
    zh: "热量 · 已确认餐食",
    ms: "KALORI · MAKANAN DISAHKAN",
  },
  "SLEEP · HOURS PER NIGHT": {
    zh: "睡眠 · 每晚小时数",
    ms: "TIDUR · JAM SEMALAM",
  },
  "WEIGHT · KG": { zh: "体重 · KG", ms: "BERAT · KG" },
  "WEIGHT · LB": { zh: "体重 · LB", ms: "BERAT · LB" },
  Protein: { zh: "蛋白质", ms: "Protein" },
  Carbs: { zh: "碳水", ms: "Karbohidrat" },
  Fat: { zh: "脂肪", ms: "Lemak" },
  "Suggested split:": { zh: "推荐营养配比：", ms: "Cadangan agihan:" },
  "Back to home": { zh: "返回首页", ms: "Kembali ke utama" },
  "7 days": { zh: "7 天", ms: "7 hari" },
  "30 days": { zh: "30 天", ms: "30 hari" },
};

function translateByPattern(
  text: string,
  lang: "zh" | "ms"
): string | null {
  // e.g. "Upcoming (2)", "Overdue (4)", "Completed (5)", "All (5)", "Custom (1)", "Default (4)"
  const countParen = /^(Upcoming|Overdue|Completed|All|Custom|Default|Pending)\s*\((\d+)\)$/.exec(
    text
  );
  if (countParen) {
    const base = PHRASES[countParen[1]]?.[lang] ?? countParen[1];
    return `${base} (${countParen[2]})`;
  }

  // e.g. "5 completed", "2 upcoming", "4 overdue"
  const numWord = /^(\d+)\s+(completed|upcoming|overdue)$/i.exec(text);
  if (numWord) {
    const wordKey =
      numWord[2][0].toUpperCase() + numWord[2].slice(1).toLowerCase();
    const translatedWord = PHRASES[wordKey]?.[lang] ?? numWord[2];
    return lang === "zh"
      ? `${translatedWord} ${numWord[1]}`
      : `${numWord[1]} ${translatedWord.toLowerCase()}`;
  }

  // e.g. "Daily at 18:00"
  const dailyAt = /^Daily at (\d{1,2}:\d{2})$/.exec(text);
  if (dailyAt) {
    return lang === "zh"
      ? `每天 ${dailyAt[1]}`
      : `Setiap hari pada ${dailyAt[1]}`;
  }

  // e.g. "Saved for 18:00 daily (fires on mobile)"
  const savedDaily = /^Saved for (\d{1,2}:\d{2}) daily \(fires on mobile\)$/.exec(
    text
  );
  if (savedDaily) {
    return lang === "zh"
      ? `已设为每天 ${savedDaily[1]}（手机端提醒）`
      : `Disimpan untuk ${savedDaily[1]} setiap hari (aktif di telefon)`;
  }

  // e.g. "Scheduled for 18:00 daily"
  const schedDaily = /^Scheduled for (\d{1,2}:\d{2}) daily$/.exec(text);
  if (schedDaily) {
    return lang === "zh"
      ? `已安排为每天 ${schedDaily[1]}`
      : `Dijadualkan setiap hari pada ${schedDaily[1]}`;
  }

  // e.g. "Enabled · 2 scheduled reminders"
  const schedCount = /^Enabled · (\d+) scheduled reminders?$/.exec(text);
  if (schedCount) {
    return lang === "zh"
      ? `已开启 · ${schedCount[1]} 条定时提醒`
      : `Aktif · ${schedCount[1]} peringatan dijadualkan`;
  }

  // e.g. "Syncs with Task Management (Active)." / "(Off)."
  const syncTask = /^Syncs with Task Management \((Active|Off)\)\.$/.exec(text);
  if (syncTask) {
    const state =
      syncTask[1] === "Active"
        ? lang === "zh"
          ? "已开启"
          : "Aktif"
        : lang === "zh"
        ? "已关闭"
        : "Mati";
    return lang === "zh"
      ? `与任务管理实时同步（${state}）。`
      : `Disegerakkan dengan Pengurusan Tugasan (${state}).`;
  }

  // e.g. "Preview: RM 1,250.00"
  const preview = /^Preview:\s*(.+)$/.exec(text);
  if (preview) {
    return lang === "zh" ? `预览：${preview[1]}` : `Pratonton: ${preview[1]}`;
  }

  // e.g. "Joined · 2 members"
  const joinedMembers = /^Joined · (\d+) members?$/.exec(text);
  if (joinedMembers) {
    return lang === "zh"
      ? `已加入 · ${joinedMembers[1]} 位成员`
      : `Disertai · ${joinedMembers[1]} ahli`;
  }

  // e.g. "1 custom · 4 default · Select a category to create a task with it"
  const catSummary = /^(\d+) custom · (\d+) default · Select a category to create a task with it$/.exec(
    text
  );
  if (catSummary) {
    return lang === "zh"
      ? `${catSummary[1]} 个自定义 · ${catSummary[2]} 个默认 · 点击分类快速创建任务`
      : `${catSummary[1]} tersuai · ${catSummary[2]} lalai · Pilih kategori untuk cipta tugasan`;
  }

  // e.g. "Updated 19 Nov 2026"
  const updated = /^Updated (.+)$/.exec(text);
  if (updated) {
    return lang === "zh"
      ? `更新于 ${updated[1]}`
      : `Dikemas kini ${updated[1]}`;
  }

  // e.g. "Good morning, syyyyy" / "Good afternoon, ..." / "Good evening, ..."
  const greetName = /^(Good morning|Good afternoon|Good evening),\s*(.+)$/.exec(
    text
  );
  if (greetName) {
    const map: Record<string, TranslationPair> = {
      "Good morning": { zh: "早上好", ms: "Selamat pagi" },
      "Good afternoon": { zh: "下午好", ms: "Selamat tengah hari" },
      "Good evening": { zh: "晚上好", ms: "Selamat petang" },
    };
    const g = map[greetName[1]][lang];
    return `${g}, ${greetName[2]}`;
  }

  // e.g. "BADGES · 2 OF 6"
  const badgesOf = /^BADGES · (\d+) OF (\d+)$/.exec(text);
  if (badgesOf) {
    return lang === "zh"
      ? `徽章 · 已获得 ${badgesOf[1]} / ${badgesOf[2]}`
      : `LENCANA · ${badgesOf[1]} DARIPADA ${badgesOf[2]}`;
  }

  // e.g. "Language updated to ..."
  const langUpdated = /^Language updated to (.+)\.$/.exec(text);
  if (langUpdated) {
    return lang === "zh"
      ? `语言已切换为 ${langUpdated[1]}。`
      : `Bahasa dikemas kini kepada ${langUpdated[1]}.`;
  }

  // e.g. "Display currency set to ..."
  const currUpdated = /^Display currency set to (.+)\.$/.exec(text);
  if (currUpdated) {
    return lang === "zh"
      ? `显示货币已设为 ${currUpdated[1]}。`
      : `Mata wang paparan ditetapkan kepada ${currUpdated[1]}.`;
  }

  // e.g. "Units updated to ..."
  const unitUpdated = /^Units updated to (.+)\.$/.exec(text);
  if (unitUpdated) {
    return lang === "zh"
      ? `单位已切换为 ${unitUpdated[1]}。`
      : `Unit dikemas kini kepada ${unitUpdated[1]}.`;
  }

  // e.g. "Health reminder saved for 18:00 daily (fires on mobile)."
  const healthSaved = /^Health reminder saved for (\d{1,2}:\d{2}) daily \(fires on mobile\)\.$/.exec(
    text
  );
  if (healthSaved) {
    return lang === "zh"
      ? `健康提醒已保存为每天 ${healthSaved[1]}（手机端触发通知）。`
      : `Peringatan kesihatan disimpan untuk ${healthSaved[1]} setiap hari (aktif di telefon).`;
  }

  return null;
}

export function translateText(
  input: string,
  language: AppLanguageCode
): string {
  if (!input || language === "en-MY") return input;
  const bucket: "zh" | "ms" = language === "zh-CN" ? "zh" : "ms";
  const trimmed = input.trim();
  if (!trimmed) return input;

  const exact = PHRASES[trimmed];
  if (exact) {
    return input.replace(trimmed, exact[bucket]);
  }

  const patterned = translateByPattern(trimmed, bucket);
  if (patterned) {
    return input.replace(trimmed, patterned);
  }

  return input;
}

/**
 * Translates string children inside shared UI primitives (`AppUI`, `MoneyUI`, `HealthUI`)
 * while leaving React elements and numbers untouched.
 */
export function translateNode(
  node: React.ReactNode,
  language: AppLanguageCode
): React.ReactNode {
  if (language === "en-MY") return node;
  if (typeof node === "string") {
    return translateText(node, language);
  }
  if (Array.isArray(node)) {
    return node.map((child) =>
      typeof child === "string" ? translateText(child, language) : child
    );
  }
  return node;
}
