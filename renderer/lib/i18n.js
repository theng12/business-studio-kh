/**
 * Lightweight reactive i18n layer for English (en), Khmer (km), and Chinese (zh).
 *
 * Design:
 *   - Uses English UI strings directly as keys (`t('Selling')`), so untranslated
 *     strings gracefully fall back to English and existing English tests stay green.
 *   - Persists choice in localStorage (`App.locale`) and updates `<html lang="...">`.
 *   - Adding new translations later is just adding entries to `KM` and `ZH` below.
 */
import { useEffect, useState } from 'react';

export const LOCALE_STORAGE_KEY = 'App.locale';
export const LOCALES = [
  { code: 'en', short: 'EN', label: 'English' },
  { code: 'km', short: 'ខ្មែរ', label: 'ភាសាខ្មែរ' },
  { code: 'zh', short: '中文', label: '中文' },
];

const KM = {
  // Core chrome
  'Search': 'ស្វែងរក',
  'Home': 'ទំព័រដើម',
  'Modules': 'ម៉ូឌុល',
  'Settings': 'ការកំណត់',
  'History': 'ប្រវត្តិ',
  'Business Overview': 'ទិដ្ឋភាពទូទៅនៃអាជីវកម្ម',

  // Top-level modules
  'Selling': 'ការលក់',
  'Purchasing': 'ការទិញចូល',
  'Inventory': 'ស្តុកទំនិញ',
  'Products': 'ផលិតផល',
  'Customers': 'អតិថិជន',
  'People': 'បុគ្គលិក',
  'Accounting & Finance': 'គណនេយ្យ និងហិរញ្ញវត្ថុ',
  'Reports': 'របាយការណ៍',
  'Studio & E-Commerce': 'ស្ទូឌីយោ និងអ៊ី-ខមមឺស',
  'System': 'ប្រព័ន្ធ',

  // Selling
  'Sales Overview': 'ទិដ្ឋភាពទូទៅនៃការលក់',
  'POS Sale': 'លក់ POS',
  'Invoice': 'វិក្កយបត្រ',
  'Invoice Sales': 'វិក្កយបត្រលក់',
  'Quotation': 'សម្រង់តម្លៃ',
  'Quotations': 'សម្រង់តម្លៃ',
  'Sales Orders': 'បញ្ជាទិញលក់',
  'Sales Return': 'ការប្តូរ/ប្រគល់ទំនិញវិញ',
  'Sales Returns': 'ការប្រគល់ទំនិញវិញ',
  'Delivery': 'ការដឹកជញ្ជូន',
  'Packing': 'ការវេចខ្ចប់',
  'Delivery Orders': 'បញ្ជាដឹកជញ្ជូន',
  'Pricing & Promotion': 'តម្លៃ និងប្រូម៉ូសិន',
  'Promotion Management': 'ការគ្រប់គ្រងប្រូម៉ូសិន',
  'Price Rules': 'ច្បាប់កំណត់តម្លៃ',

  // Purchasing
  'Purchasing Overview': 'ទិដ្ឋភាពទូទៅនៃការទិញ',
  'Purchase Orders': 'បញ្ជាទិញ (PO)',
  'Purchase-In': 'ទទួលទំនិញចូល',
  'Purchase Return': 'ប្រគល់ទំនិញទៅអ្នកផ្គត់ផ្គង់',
  'Suppliers': 'អ្នកផ្គត់ផ្គង់',
  'Supplier Statement': 'របាយការណ៍អ្នកផ្គត់ផ្គង់',
  'Cost Calculator': 'គណនាថ្លៃដើម',

  // Inventory
  'Inventory Overview': 'ទិដ្ឋភាពទូទៅស្តុក',
  'Stock List': 'បញ្ជីស្តុក',
  'Stock Transfer': 'ផ្ទេរស្តុក',
  'Stock Adjustment': 'កែតម្រូវស្តុក',
  'Stock History': 'ប្រវត្តិស្តុក',
  'Expiry Report': 'របាយការណ៍ផុតកំណត់',
  'Warehouse List': 'បញ្ជីឃ្លាំង',
  'Warehouse & Location List': 'បញ្ជីឃ្លាំង និងសាខា',

  // Products
  'Product Overview': 'ទិដ្ឋភាពទូទៅផលិតផល',
  'Product Library': 'បណ្ណាល័យផលិតផល',
  'Brands': 'ម៉ាកយីហោ',
  'Units': 'ឯកតា',
  'Price Groups': 'ក្រុមតម្លៃ',
  'Product Setup': 'ការកំណត់ផលិតផល',
  'Companies': 'ក្រុមហ៊ុន',

  // Customers
  'Customer Overview': 'ទិដ្ឋភាពទូទៅអតិថិជន',
  'Customer List': 'បញ្ជីអតិថិជន',
  'Customer Groups': 'ក្រុមអតិថិជន',
  'Balance Statements': 'របាយការណ៍សមតុល្យ (AR)',
  'Customer Balance Statements (AR)': 'របាយការណ៍ជំពាក់អតិថិជន (AR)',
  'Loyalty & Points': 'ពិន្ទុសមាជិកភាព',

  // People & Fleet
  'People Overview': 'ទិដ្ឋភាពទូទៅបុគ្គលិក',
  'People & Fleet Overview': 'ទិដ្ឋភាពទូទៅបុគ្គលិក និងយានយន្ត',
  'Staff': 'បុគ្គលិក',
  'Leave': 'ច្បាប់ឈប់សម្រាក',
  'Attendance': 'វត្តមាន',
  'Review': 'ត្រួតពិនិត្យ',
  'Corrections': 'កែតម្រូវ',
  'Overtime': 'ថែមម៉ោង',
  'Lateness': 'មកយឺត',
  'Pay': 'ប្រាក់ខែ',
  'Payroll': 'បើកប្រាក់ខែ',
  'Loans': 'កម្ចីបុគ្គលិក',
  'HR & Payroll Setup': 'ការកំណត់បុគ្គលិក និងប្រាក់ខែ',
  'Fleet & Fuel': 'យានយន្ត និងប្រេងឥន្ធនៈ',
  'Fuel Setup': 'ការកំណត់ប្រេងឥន្ធនៈ',
  'Asset Setup': 'ការកំណត់ទ្រព្យសកម្ម',
  'Overview': 'ទិដ្ឋភាពទូទៅ',
  'Vehicles & machines': 'យានយន្ត និងម៉ាស៊ីន',
  'Fill-ups': 'ចាក់ប្រេង',
  'Tanks & dips': 'ធុងប្រេង',
  'Prices': 'តម្លៃប្រេង',

  // Accounting & Finance
  'Accounting': 'គណនេយ្យ',
  'Financial Statements': 'របាយការណ៍ហិរញ្ញវត្ថុ',
  'Chart of Accounts': 'តារាងគណនី',
  'Journal Entries': 'កំណត់ត្រាទិនានុប្បវត្តិ',
  'VAT 10% Return': 'របាយការណ៍អាករ VAT 10%',
  'Cambodia 10% VAT Return': 'ប្រកាសអាករ VAT 10% (កម្ពុជា)',
  'Finance & Expenses': 'ហិរញ្ញវត្ថុ និងចំណាយ',
  'Expenses': 'ចំណាយ',
  'Money accounts': 'គណនីសាច់ប្រាក់',
  'Asset Management': 'គ្រប់គ្រងទ្រព្យសកម្ម',
  'Register': 'បញ្ជីទ្រព្យសកម្ម',
  'Depreciation': 'រំលស់',
  'Tax year': 'ឆ្នាំពន្ធ',
  'Trade Finance': 'ហិរញ្ញប្បទានពាណិជ្ជកម្ម',
  'Facilities': 'ឥណទានធនាគារ',
  'Drawdowns': 'ដកប្រាក់កម្ចី',
  'Interest': 'ការប្រាក់',
  'Reminders': 'ការរំលឹក',

  // Reports
  'Executive Reports': 'របាយការណ៍ប្រតិបត្តិ',
  'COGS & P&L': 'ថ្លៃដើម និងចំណេញខាត',
  'Inventory Valuation': 'ការវាយតម្លៃស្តុក',
  'Stock Aging (90+d)': 'ស្តុកយូរថ្ងៃ (90+ថ្ងៃ)',
  'Supplier Analysis': 'វិភាគអ្នកផ្គត់ផ្គង់',
  'Credit Exposure (AR)': 'បំណុលអតិថិជន (AR)',

  // Studio & E-Commerce
  'E-Commerce & Channels': 'អ៊ី-ខមមឺស និងបណ្តាញលក់',
  'Storefront & Orders': 'ហាងអនឡាញ និងការបញ្ជាទិញ',
  'Storefront & Online Orders': 'ហាងអនឡាញ និងការបញ្ជាទិញ',
  'Bakong KHQR': 'បាគង KHQR',
  'Bakong KHQR Payments': 'ការទូទាត់បាគង KHQR',
  'Telegram Channel': 'ឆានែល Telegram',
  'Telegram Channel & Alerts': 'ឆានែល Telegram និងការជូនដំណឹង',
  'Invoice & Doc Designer': 'រចនាវិក្កយបត្រ និងឯកសារ',
  'Invoice & Document Layout Designer': 'រចនាទម្រង់វិក្កយបត្រ និងឯកសារ',
  'Images & AI': 'រូបភាព និង AI',
  'Image Workspace': 'កន្លែងកែរូបភាព',
  'AI Studio': 'ស្ទូឌីយោ AI',
  'Overlay Studio': 'ស្ទូឌីយោ Overlay',
  'Export Center': 'មជ្ឈមណ្ឌលនាំចេញ',
  'Social': 'បណ្តាញសង្គម',
  'Social Grid': 'រូបភាពបណ្តាញសង្គម',
  'Labels': 'ស្លាកសញ្ញា',
  'Label Templates': 'គំរូស្លាក',
  'Generate & Print': 'បង្កើត និងបោះពុម្ព',
  'Barcode Maker': 'បង្កើតបាកូដ',
  'Label History': 'ប្រវត្តិស្លាក',
  'Catalogs': 'កាតាឡុក',
  'Catalog Templates': 'គំរូកាតាឡុក',
  'Catalog Projects': 'គម្រោងកាតាឡុក',

  // Settings tabs & groups
  'Workspace': 'កន្លែងធ្វើការ',
  'Operations': 'ប្រតិបត្តិការ',
  'System & Data': 'ប្រព័ន្ធ និងទិន្នន័យ',
  'General': 'ទូទៅ',
  'Company & Branches': 'ក្រុមហ៊ុន និងសាខា',
  'Products & Pricing': 'ផលិតផល និងតម្លៃ',
  'Studio & Export': 'ស្ទូឌីយោ និងនាំចេញ',
  'People & Payroll': 'បុគ្គលិក និងប្រាក់ខែ',
  'Operations & Assets': 'ប្រតិបត្តិការ និងទ្រព្យសកម្ម',
  'Data & Backups': 'ទិន្នន័យ និងបម្រុងទុក',
  'Network & Sync': 'បណ្តាញ និងសមកាលកម្ម',
  'Roles & permissions': 'តួនាទី និងសិទ្ធិ',
  'About & Support': 'អំពីកម្មវិធី និងជំនួយ',
  'Categories': 'ប្រភេទទំនិញ',
  'Backups': 'បម្រុងទុកទិន្នន័យ',
  'Recently deleted': 'ទើបលុបថ្មីៗ',
  'Branches': 'សាខា និងឃ្លាំង',
  'Support': 'ជំនួយ',
  'About': 'អំពីកម្មវិធី',

  // Business Mode & Multi-Industry Presets
  'Business Mode': 'របៀបអាជីវកម្ម',
  'Business Mode & Industry Preset': 'របៀបអាជីវកម្ម និងប្រភេទឧស្សាហកម្ម',
  'Keep Core business modules always ready and enable only the Niche add-ons your industry uses.': 'រក្សាទុកម៉ូឌុលស្នូលជានិច្ច ហើយបើកតែមុខងារបន្ថែមដែលឧស្សាហកម្មរបស់អ្នកត្រូវការ។',
  'Core Modules': 'ម៉ូឌុលស្នូល',
  'Core': 'ស្នូល',
  'Niche': 'បន្ថែម',
  'Module': 'ម៉ូឌុល',
  'Active': 'កំពុងប្រើ',
  'Enabled': 'បានបើក',
  'Always included:': 'រួមបញ្ចូលជានិច្ច៖',
  'Reset to General Retail': 'កំណត់ទៅលក់រាយទូទៅវិញ',
  'Sidebar updated': 'បានកែតម្រូវរបារចំហៀង',
  'Also tailor sidebar modules to match this preset': 'កែតម្រូវម៉ូឌុលរបារចំហៀងឱ្យត្រូវតាមប្រភេទអាជីវកម្មនេះផងដែរ',
  'Core modules stay visible': 'ម៉ូឌុលស្នូលនៅតែបង្ហាញជានិច្ច',
  'Niche Add-On Features': 'មុខងារបន្ថែមតាមឧស្សាហកម្ម',
  'Toggle individual industry capabilities or optional modules anytime.': 'បើក ឬបិទមុខងារតាមឧស្សាហកម្ម ឬម៉ូឌុលបន្ថែមបានគ្រប់ពេល។',
  'General Retail & Wholesale': 'លក់រាយ និងបោះដុំទូទៅ',
  'Tiles, Hardware & Building Materials': 'ក្បឿង គ្រឿងដែក និងសម្ភារៈសំណង់',
  'Production Factory & Manufacturing': 'រោងចក្រផលិតកម្ម និងឧស្សាហកម្ម',
  'Farm & Plantation': 'កសិដ្ឋាន និងចម្ការ',
  'Hotels & Hospitality': 'សណ្ឋាគារ និងបដិសណ្ឋារកិច្ច',
  'Property & Equipment Rentals': 'ជួលអចលនទ្រព្យ និងឧបករណ៍',
  'Custom Business Mix': 'អាជីវកម្មចម្រុះតាមតម្រូវការ',
  'Tiles & Building Materials': 'ក្បឿង និងសម្ភារៈសំណង់',
  'Production Factory & BOM': 'រោងចក្រផលិតកម្ម និង BOM',
  'Fleet & Fuel Tracking': 'ការតាមដានយានយន្ត និងប្រេងឥន្ធនៈ',
  'Fixed Assets & Depreciation': 'ទ្រព្យសកម្មថេរ និងរំលស់',
  'Trade Finance & Bank Facilities': 'ហិរញ្ញវត្ថុពាណិជ្ជកម្ម និងឥណទានធនាគារ',
  'Trading & Landed Cost': 'ពាណិជ្ជកម្ម និងថ្លៃដើមនាំចូល',
  'Factory BOM & Yield': 'រោងចក្រ BOM និងផលិតផល',
  'Harvest Yield Cost': 'ថ្លៃដើមប្រមូលផល',
  'Room & Service Cost': 'ថ្លៃដើមបន្ទប់ និងសេវាកម្ម',
  'Rental Rate Tiers': 'កម្រិតតម្លៃជួល',
};

const ZH = {
  // Core chrome
  'Search': '搜索',
  'Home': '首页',
  'Modules': '模块',
  'Settings': '设置',
  'History': '历史记录',
  'Business Overview': '业务总览',

  // Top-level modules
  'Selling': '销售',
  'Purchasing': '采购',
  'Inventory': '库存',
  'Products': '产品',
  'Customers': '客户',
  'People': '人事',
  'Accounting & Finance': '会计与财务',
  'Reports': '报表',
  'Studio & E-Commerce': '工作室与电商',
  'System': '系统',

  // Selling
  'Sales Overview': '销售总览',
  'POS Sale': 'POS 收银',
  'Invoice': '发票',
  'Invoice Sales': '销售发票',
  'Quotation': '报价单',
  'Quotations': '报价单',
  'Sales Orders': '销售订单',
  'Sales Return': '销售退货',
  'Sales Returns': '销售退货',
  'Delivery': '配送',
  'Packing': '打包',
  'Delivery Orders': '送货单',
  'Pricing & Promotion': '定价与促销',
  'Promotion Management': '促销管理',
  'Price Rules': '价格规则',

  // Purchasing
  'Purchasing Overview': '采购总览',
  'Purchase Orders': '采购订单',
  'Purchase-In': '采购入库',
  'Purchase Return': '采购退货',
  'Suppliers': '供应商',
  'Supplier Statement': '供应商对账单',
  'Cost Calculator': '成本计算器',

  // Inventory
  'Inventory Overview': '库存总览',
  'Stock List': '库存列表',
  'Stock Transfer': '库存调拨',
  'Stock Adjustment': '库存调整',
  'Stock History': '库存流水',
  'Expiry Report': '有效期报表',
  'Warehouse List': '仓库列表',
  'Warehouse & Location List': '仓库与门店列表',

  // Products
  'Product Overview': '产品总览',
  'Product Library': '产品库',
  'Brands': '品牌',
  'Units': '计量单位',
  'Price Groups': '价格分组',
  'Product Setup': '产品设置',
  'Companies': '公司',

  // Customers
  'Customer Overview': '客户总览',
  'Customer List': '客户列表',
  'Customer Groups': '客户分组',
  'Balance Statements': '应收对账单 (AR)',
  'Customer Balance Statements (AR)': '客户应收对账单 (AR)',
  'Loyalty & Points': '会员与积分',

  // People & Fleet
  'People Overview': '人事总览',
  'People & Fleet Overview': '人事与车队总览',
  'Staff': '员工',
  'Leave': '请假',
  'Attendance': '考勤',
  'Review': '审核',
  'Corrections': '补卡/更正',
  'Overtime': '加班',
  'Lateness': '迟到',
  'Pay': '薪酬',
  'Payroll': '工资单',
  'Loans': '员工借款',
  'HR & Payroll Setup': '人事与薪资设置',
  'Fleet & Fuel': '车队与燃油',
  'Fuel Setup': '燃油设置',
  'Asset Setup': '资产设置',
  'Overview': '总览',
  'Vehicles & machines': '车辆与设备',
  'Fill-ups': '加油记录',
  'Tanks & dips': '油罐与测量',
  'Prices': '油价',

  // Accounting & Finance
  'Accounting': '会计',
  'Financial Statements': '财务报表',
  'Chart of Accounts': '会计科目表',
  'Journal Entries': '记账凭证',
  'VAT 10% Return': '增值税 VAT 10%',
  'Cambodia 10% VAT Return': '柬埔寨 10% 增值税申报',
  'Finance & Expenses': '财务与费用',
  'Expenses': '费用支出',
  'Money accounts': '资金账户',
  'Asset Management': '固定资产管理',
  'Register': '资产登记',
  'Depreciation': '折旧',
  'Tax year': '税务年度',
  'Trade Finance': '贸易融资',
  'Facilities': '授信额度',
  'Drawdowns': '提款记录',
  'Interest': '利息',
  'Reminders': '提醒',

  // Reports
  'Executive Reports': '经营报表',
  'COGS & P&L': '成本与损益 (P&L)',
  'Inventory Valuation': '库存估值',
  'Stock Aging (90+d)': '库龄分析 (90天+)',
  'Supplier Analysis': '供应商分析',
  'Credit Exposure (AR)': '客户信用与应收 (AR)',

  // Studio & E-Commerce
  'E-Commerce & Channels': '电商与渠道',
  'Storefront & Orders': '网店与订单',
  'Storefront & Online Orders': '网店与在线订单',
  'Bakong KHQR': 'Bakong KHQR',
  'Bakong KHQR Payments': 'Bakong KHQR 收款',
  'Telegram Channel': 'Telegram 频道',
  'Telegram Channel & Alerts': 'Telegram 通知频道',
  'Invoice & Doc Designer': '单据模板设计器',
  'Invoice & Document Layout Designer': '发票与单据版式设计器',
  'Images & AI': '图片与 AI',
  'Image Workspace': '图片工作台',
  'AI Studio': 'AI 工作室',
  'Overlay Studio': '图层模板',
  'Export Center': '导出中心',
  'Social': '社交媒体',
  'Social Grid': '社媒九宫格',
  'Labels': '标签',
  'Label Templates': '标签模板',
  'Generate & Print': '生成与打印',
  'Barcode Maker': '条码生成',
  'Label History': '标签历史',
  'Catalogs': '产品图册',
  'Catalog Templates': '图册模板',
  'Catalog Projects': '图册项目',

  // Settings tabs & groups
  'Workspace': '工作区',
  'Operations': '运营配置',
  'System & Data': '系统与数据',
  'General': '常规',
  'Company & Branches': '公司与门店',
  'Products & Pricing': '商品与定价',
  'Studio & Export': '工作室与导出',
  'People & Payroll': '人事与薪资',
  'Operations & Assets': '资产与燃油',
  'Data & Backups': '数据与备份',
  'Network & Sync': '网络与同步',
  'Roles & permissions': '角色与权限',
  'About & Support': '关于与支持',
  'Categories': '分类',
  'Backups': '备份',
  'Recently deleted': '最近删除',
  'Branches': '门店与仓库',
  'Support': '支持',
  'About': '关于',

  // Business Mode & Multi-Industry Presets
  'Business Mode': '业务模式',
  'Business Mode & Industry Preset': '业务模式与行业预设',
  'Keep Core business modules always ready and enable only the Niche add-ons your industry uses.': '始终保留核心业务模块，并按需启用适合您行业的专属扩展功能。',
  'Core Modules': '核心模块',
  'Core': '核心',
  'Niche': '行业扩展',
  'Module': '模块',
  'Active': '当前使用',
  'Enabled': '已启用',
  'Always included:': '始终包含：',
  'Reset to General Retail': '重置为通用零售',
  'Sidebar updated': '侧边栏已更新',
  'Also tailor sidebar modules to match this preset': '同时调整侧边栏模块以匹配此行业预设',
  'Core modules stay visible': '核心模块始终可见',
  'Niche Add-On Features': '行业扩展功能',
  'Toggle individual industry capabilities or optional modules anytime.': '随时单独开启或关闭各项行业能力及可选模块。',
  'General Retail & Wholesale': '通用零售与批发',
  'Tiles, Hardware & Building Materials': '瓷砖、五金与建材',
  'Production Factory & Manufacturing': '生产工厂与制造业',
  'Farm & Plantation': '农场与种植园',
  'Hotels & Hospitality': '酒店与住宿业',
  'Property & Equipment Rentals': '物业与设备租赁',
  'Custom Business Mix': '自定义综合业务',
  'Tiles & Building Materials': '瓷砖与建材',
  'Production Factory & BOM': '生产工厂与 BOM',
  'Fleet & Fuel Tracking': '车队与燃油追踪',
  'Fixed Assets & Depreciation': '固定资产与折旧',
  'Trade Finance & Bank Facilities': '贸易融资与银行授信',
  'Trading & Landed Cost': '贸易与到岸成本',
  'Factory BOM & Yield': '工厂 BOM 与良率',
  'Harvest Yield Cost': '收成与产量成本',
  'Room & Service Cost': '客房与服务成本',
  'Rental Rate Tiers': '日/周/月租赁阶梯价',
};

const DICTIONARIES = { en: null, km: KM, zh: ZH };

function loadInitialLocale() {
  try {
    const saved = localStorage.getItem(LOCALE_STORAGE_KEY);
    if (saved === 'en' || saved === 'km' || saved === 'zh') return saved;
  } catch {}
  return 'en';
}

let currentLocale = loadInitialLocale();
const listeners = new Set();

function applyHtmlLang(code) {
  try {
    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.lang = code;
    }
  } catch {}
}
applyHtmlLang(currentLocale);

export function getLocale() {
  return currentLocale;
}

export function setLocale(next) {
  if (next !== 'en' && next !== 'km' && next !== 'zh') return;
  if (next === currentLocale) return;
  currentLocale = next;
  try { localStorage.setItem(LOCALE_STORAGE_KEY, next); } catch {}
  applyHtmlLang(next);
  for (const fn of listeners) fn(next);
}

export function t(text, locale = currentLocale) {
  if (!text || locale === 'en') return text;
  const dict = DICTIONARIES[locale];
  return (dict && dict[text]) || text;
}

export function useLocale() {
  const [locale, setLoc] = useState(currentLocale);
  useEffect(() => {
    listeners.add(setLoc);
    return () => { listeners.delete(setLoc); };
  }, []);
  return [locale, setLocale, (text) => t(text, locale)];
}
