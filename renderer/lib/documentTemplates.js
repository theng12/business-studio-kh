/**
 * Document Templates, Block Schema, Built-in Presets, Sample ERP Data, and
 * Pure HTML Block Renderer for Business Studio KH.
 *
 * Zero-dependency, pure ES module shared by:
 *   - DocumentDesignerPage (live interactive 3-column studio canvas)
 *   - PrintPreviewModal (isolated print iframe & paper-size preview)
 */

/* ─── Paper Sizes ─────────────────────────────────────────────────── */

export const PAPER_SIZES = {
  A4: { id: 'A4', label: 'A4', description: '210 × 297 mm', widthMm: 210, heightMm: 297, thermal: false, previewPx: 680 },
  A5: { id: 'A5', label: 'A5', description: '148 × 210 mm', widthMm: 148, heightMm: 210, thermal: false, previewPx: 500 },
  '80mm': { id: '80mm', label: '80mm', description: '80mm Thermal', widthMm: 80, heightMm: 297, thermal: true, previewPx: 320 },
  '58mm': { id: '58mm', label: '58mm', description: '58mm Thermal', widthMm: 58, heightMm: 297, thermal: true, previewPx: 248 },
};

export const PAGE_MARGINS = {
  compact: {
    id: 'compact',
    label: 'Compact',
    sheetPadding: '20px 24px',
    thermalPadding: '12px 10px',
    printMm: 8,
    thermalPrintMm: 2,
  },
  normal: {
    id: 'normal',
    label: 'Standard',
    sheetPadding: '36px 40px',
    thermalPadding: '16px 14px',
    printMm: 14,
    thermalPrintMm: 3,
  },
  wide: {
    id: 'wide',
    label: 'Wide',
    sheetPadding: '48px 52px',
    thermalPadding: '22px 18px',
    printMm: 20,
    thermalPrintMm: 5,
  },
};

/* ─── 1. Document Types (All 10 ERP Forms) ────────────────────────── */

export const DOCUMENT_TYPES = [
  {
    id: 'invoice',
    label: 'Sale Invoice',
    khmerLabel: 'វិក្កយបត្រលក់',
    shortLabel: 'Invoice',
    category: 'Sales',
    defaultPaperSize: 'A4',
    defaultTitle: 'SALE INVOICE',
    formalTitle: 'វិក្កយបត្រអាករ / TAX INVOICE',
    partyLabel: 'Bill To / អតិថិជន',
  },
  {
    id: 'quotation',
    label: 'Quotation',
    khmerLabel: 'សម្រង់តម្លៃ',
    shortLabel: 'Quotation',
    category: 'Sales',
    defaultPaperSize: 'A4',
    defaultTitle: 'QUOTATION',
    formalTitle: 'សម្រង់តម្លៃ / QUOTATION',
    partyLabel: 'Prepared For / អតិថិជន',
  },
  {
    id: 'pos',
    label: 'POS Receipt',
    khmerLabel: 'បង្កាន់ដៃលក់រាយ',
    shortLabel: 'POS Receipt',
    category: 'Sales',
    defaultPaperSize: '80mm',
    defaultTitle: 'SALES RECEIPT',
    formalTitle: 'បង្កាន់ដៃទទួលប្រាក់ / RECEIPT',
    partyLabel: 'Customer / អតិថិជន',
  },
  {
    id: 'delivery',
    label: 'Delivery Note',
    khmerLabel: 'ប័ណ្ណដឹកជញ្ជូន',
    shortLabel: 'Delivery',
    category: 'Inventory',
    defaultPaperSize: 'A4',
    defaultTitle: 'DELIVERY NOTE',
    formalTitle: 'ប័ណ្ណដឹកជញ្ជូនទំនិញ / DELIVERY NOTE',
    partyLabel: 'Deliver To / អាសយដ្ឋានដឹកជញ្ជូន',
  },
  {
    id: 'stock_transfer',
    label: 'Stock Transfer',
    khmerLabel: 'ប័ណ្ណផ្ទេរស្តុក',
    shortLabel: 'Transfer',
    category: 'Inventory',
    defaultPaperSize: 'A4',
    defaultTitle: 'STOCK TRANSFER',
    formalTitle: 'ប័ណ្ណផ្ទេរទំនិញ / STOCK TRANSFER',
    partyLabel: 'Destination / ឃ្លាំងទទួល',
  },
  {
    id: 'stock_adjustment',
    label: 'Stock Adjustment',
    khmerLabel: 'ប័ណ្ណកែតម្រូវស្តុក',
    shortLabel: 'Adjustment',
    category: 'Inventory',
    defaultPaperSize: 'A4',
    defaultTitle: 'STOCK ADJUSTMENT',
    formalTitle: 'ប័ណ្ណកែតម្រូវស្តុក / STOCK ADJUSTMENT',
    partyLabel: 'Warehouse / ឃ្លាំង',
  },
  {
    id: 'sales_return',
    label: 'Sales Return',
    khmerLabel: 'ប័ណ្ណប្តូរ/ត្រឡប់ទំនិញ',
    shortLabel: 'Return',
    category: 'Sales',
    defaultPaperSize: 'A4',
    defaultTitle: 'SALES RETURN',
    formalTitle: 'ប័ណ្ណត្រឡប់ទំនិញ / CREDIT NOTE',
    partyLabel: 'Returned By / អតិថិជន',
  },
  {
    id: 'purchase_order',
    label: 'Purchase Order',
    khmerLabel: 'ប័ណ្ណបញ្ជាទិញ',
    shortLabel: 'Purchase Order',
    category: 'Purchasing',
    defaultPaperSize: 'A4',
    defaultTitle: 'PURCHASE ORDER',
    formalTitle: 'ប័ណ្ណបញ្ជាទិញ / PURCHASE ORDER',
    partyLabel: 'Supplier / អ្នកផ្គត់ផ្គង់',
  },
  {
    id: 'customer_statement',
    label: 'Customer Statement',
    khmerLabel: 'របាយការណ៍គណនីអតិថិជន',
    shortLabel: 'Statement',
    category: 'Finance',
    defaultPaperSize: 'A4',
    defaultTitle: 'CUSTOMER STATEMENT',
    formalTitle: 'របាយការណ៍គណនីអតិថិជន / STATEMENT',
    partyLabel: 'Account Holder / អតិថិជន',
  },
  {
    id: 'cost_sheet',
    label: 'Costing Sheet',
    khmerLabel: 'តារាងគណនាថ្លៃដើម',
    shortLabel: 'Cost Sheet',
    category: 'Finance',
    defaultPaperSize: 'A4',
    defaultTitle: 'LANDED COST SHEET',
    formalTitle: 'តារាងគណនាថ្លៃដើម / COSTING SHEET',
    partyLabel: 'Product & Supplier / ទំនិញ និង អ្នកផ្គត់ផ្គង់',
  },
];

export const DOCUMENT_TYPE_MAP = Object.fromEntries(DOCUMENT_TYPES.map((d) => [d.id, d]));

/* ─── 2. Block Catalog ────────────────────────────────────────────── */

export const BLOCK_CATALOG = [
  {
    type: 'header_brand',
    label: 'Logo & Brand',
    description: 'Store logo, company info, VAT TIN, and document title',
    icon: 'B',
  },
  {
    type: 'doc_details',
    label: 'Document Details',
    description: 'Document number, date, status, salesperson, terms, warehouse/route',
    icon: '#',
  },
  {
    type: 'party_info',
    label: 'Customer / Party',
    description: 'Customer, supplier, or destination warehouse details',
    icon: 'P',
  },
  {
    type: 'items_table',
    label: 'Items Table',
    description: 'Line items with configurable columns and SKU-under-name option',
    icon: 'T',
  },
  {
    type: 'totals',
    label: 'Totals',
    description: 'Subtotal, discount, VAT 10%, delivery fee, grand total, paid, KHR',
    icon: '$',
  },
  {
    type: 'payment_khqr',
    label: 'Bank & KHQR',
    description: 'Bank account transfer details and Bakong KHQR scan box',
    icon: 'Q',
  },
  {
    type: 'terms_notes',
    label: 'Terms & Notes',
    description: 'Bilingual Khmer & English terms, warranty, and remarks',
    icon: 'N',
  },
  {
    type: 'signatures',
    label: 'Signature Lines',
    description: '2, 3, or 4 editable signature columns for approvals and handoff',
    icon: 'S',
  },
  {
    type: 'free_text',
    label: 'Free Text',
    description: 'Custom heading and aligned text block',
    icon: 'A',
  },
  {
    type: 'loyalty_points',
    label: 'Loyalty Points',
    description: 'Customer tier, points earned on invoice, balance, and expiry',
    icon: '★',
  },
];

export const BLOCK_CATALOG_MAP = Object.fromEntries(BLOCK_CATALOG.map((b) => [b.type, b]));

/* ─── 3. Built-in Presets Metadata ────────────────────────────────── */

export const BUILTIN_PRESETS = [
  {
    id: 'standard',
    name: 'Standard Clean',
    description: 'Crisp A4 business layout with boxed metadata, clean table, bank & totals, and signatures',
    paperSize: 'A4',
    accentColor: '#1d4ed8',
    fontSize: 12,
  },
  {
    id: 'compact',
    name: 'Compact Express',
    description: '80mm thermal-ready single-column receipt layout with SKU under name and KHQR',
    paperSize: '80mm',
    accentColor: '#111827',
    fontSize: 11,
  },
  {
    id: 'formal_vat',
    name: 'Formal Cambodia VAT',
    description: 'Bilingual Khmer/English A4 tax layout with VAT TIN, 10% VAT, KHR Riel total, and 4 signatures',
    paperSize: 'A4',
    accentColor: '#0f172a',
    fontSize: 12,
  },
];

export const BUILTIN_PRESET_MAP = Object.fromEntries(BUILTIN_PRESETS.map((p) => [p.id, p]));

/* ─── Default Helpers for Per-DocType Configuration ───────────────── */

function defaultSignatureTitles(docType, count = 2, bilingual = false) {
  const sets = {
    stock_transfer: bilingual
      ? ['អ្នករៀបចំ / Prepared By', 'អ្នកត្រួតពិនិត្យ / Inspector', 'អ្នកបើកបរ / Driver', 'អ្នកទទួល / Received By']
      : ['Prepared By', 'Inspector', 'Driver', 'Received By'],
    delivery: bilingual
      ? ['អ្នកទទួល / Received By', 'អ្នកដឹកជញ្ជូន / Driver', 'អ្នកត្រួតពិនិត្យ / Inspector', 'អ្នកបញ្ចេញទំនិញ / Warehouse']
      : ['Received By', 'Driver', 'Inspector', 'Warehouse'],
    purchase_order: bilingual
      ? ['អ្នករៀបចំ / Prepared By', 'អ្នកត្រួតពិនិត្យ / Checked By', 'អ្នកអនុម័ត / Approved By', 'អ្នកផ្គត់ផ្គង់ / Supplier']
      : ['Prepared By', 'Checked By', 'Approved By', 'Supplier'],
    stock_adjustment: bilingual
      ? ['អ្នករៀបចំ / Prepared By', 'អ្នកផ្ទៀងផ្ទាត់ / Verified By', 'អ្នកអនុម័ត / Approved By', 'គណនេយ្យ / Accountant']
      : ['Prepared By', 'Verified By', 'Approved By', 'Accountant'],
    cost_sheet: bilingual
      ? ['អ្នកគណនា / Prepared By', 'អ្នកត្រួតពិនិត្យ / Reviewed By', 'អ្នកអនុម័ត / Approved By', 'គណនេយ្យ / Finance']
      : ['Prepared By', 'Reviewed By', 'Approved By', 'Finance'],
    customer_statement: bilingual
      ? ['អតិថិជន / Customer', 'អ្នករៀបចំ / Prepared By', 'គណនេយ្យ / Accountant', 'អ្នកគ្រប់គ្រង / Manager']
      : ['Customer', 'Prepared By', 'Accountant', 'Manager'],
    default: bilingual
      ? ['អតិថិជន / Buyer', 'អ្នកដឹកជញ្ជូន / Delivery', 'អ្នកត្រួតពិនិត្យ / Inspector', 'អ្នកលក់ / Seller']
      : ['Buyer / Customer', 'Delivery', 'Inspector', 'Seller / Authorized'],
  };
  const list = sets[docType] || sets.default;
  if (count === 2) return [list[0], list[3]];
  if (count === 3) return [list[0], list[1], list[3]];
  return list.slice(0, 4);
}

function defaultItemsColumns(docType, presetKey = 'standard') {
  const isCompact = presetKey === 'compact';
  const isFormal = presetKey === 'formal_vat';
  const isInventoryOnly = docType === 'delivery' || docType === 'stock_transfer' || docType === 'stock_adjustment';
  const isStatement = docType === 'customer_statement';
  const isCostSheet = docType === 'cost_sheet';

  if (isStatement) {
    return [
      { key: 'no', label: isFormal ? 'ល.រ / N°' : 'N°', visible: !isCompact, align: 'center' },
      { key: 'sku', label: isFormal ? 'កាលបរិច្ឆេទ / Date' : 'Date', visible: true, align: 'left' },
      { key: 'description', label: isFormal ? 'បរិយាយ / Reference' : 'Reference / Description', visible: true, align: 'left' },
      { key: 'batch', label: 'Due Date', visible: false, align: 'left' },
      { key: 'unit', label: 'Type', visible: false, align: 'center' },
      { key: 'qty', label: isFormal ? 'ឥណពន្ធ / Debit' : 'Debit', visible: true, align: 'right' },
      { key: 'price', label: isFormal ? 'ឥណទាន / Credit' : 'Credit', visible: true, align: 'right' },
      { key: 'discount', label: 'Adj', visible: false, align: 'right' },
      { key: 'tax', label: 'Tax', visible: false, align: 'right' },
      { key: 'subtotal', label: isFormal ? 'សមតុល្យ / Balance' : 'Balance', visible: true, align: 'right' },
    ];
  }

  return [
    { key: 'no', label: isFormal ? 'ល.រ / N°' : 'N°', visible: !isCompact, align: 'center' },
    { key: 'sku', label: isFormal ? 'លេខកូដ / SKU' : 'SKU', visible: !isCompact && !isCostSheet, align: 'left' },
    { key: 'description', label: isFormal ? 'បរិយាយទំនិញ / Description' : 'Description', visible: true, align: 'left' },
    { key: 'batch', label: isFormal ? 'ឡូត៍ / Batch' : 'Batch / Lot', visible: !isCompact && (docType === 'stock_transfer' || docType === 'delivery' || docType === 'stock_adjustment'), align: 'left' },
    { key: 'unit', label: isFormal ? 'ឯកតា / Unit' : 'Unit', visible: !isCompact, align: 'center' },
    { key: 'qty', label: isFormal ? 'បរិមាណ / Qty' : 'Qty', visible: true, align: 'right' },
    { key: 'price', label: isFormal ? 'តម្លៃរាយ / Price' : (isCostSheet ? 'Unit Cost' : 'Unit Price'), visible: !isInventoryOnly, align: 'right' },
    { key: 'discount', label: isFormal ? 'បញ្ចុះតម្លៃ / Disc' : 'Discount', visible: false, align: 'right' },
    { key: 'tax', label: isFormal ? 'អាករ / Tax' : 'Tax', visible: false, align: 'right' },
    { key: 'subtotal', label: isFormal ? 'សរុប / Sub Total' : 'Sub Total', visible: !isInventoryOnly, align: 'right' },
  ];
}

function defaultDocDetailsFields(docType, presetKey = 'standard') {
  const isFormal = presetKey === 'formal_vat';
  const isCompact = presetKey === 'compact';
  const showRoute = docType === 'delivery' || docType === 'stock_transfer' || docType === 'stock_adjustment' || docType === 'purchase_order';

  return [
    { key: 'docNumber', label: isFormal ? 'លេខឯកសារ / Doc No' : 'Doc No', visible: true },
    { key: 'date', label: isFormal ? 'កាលបរិច្ឆេទ / Date' : 'Date', visible: true },
    { key: 'status', label: isFormal ? 'ស្ថានភាព / Status' : 'Status', visible: !isCompact },
    { key: 'salesperson', label: isFormal ? 'អ្នករៀបចំ / Prepared By' : 'Salesperson / By', visible: !isCompact },
    { key: 'paymentTerms', label: isFormal ? 'លក្ខខណ្ឌទូទាត់ / Terms' : 'Payment Terms', visible: !isCompact && docType !== 'stock_transfer' && docType !== 'stock_adjustment' },
    { key: 'warehouseRoute', label: isFormal ? 'ឃ្លាំង / ផ្លូវ / Warehouse' : 'Warehouse / Route', visible: showRoute },
  ];
}

function defaultTotalsFields(docType, presetKey = 'standard') {
  const isFormal = presetKey === 'formal_vat';
  const isCompact = presetKey === 'compact';
  const hasMoney = docType !== 'delivery' && docType !== 'stock_transfer' && docType !== 'stock_adjustment';

  return [
    { key: 'subtotal', label: isFormal ? 'សរុបរង / Subtotal' : 'Subtotal', visible: hasMoney },
    { key: 'discount', label: isFormal ? 'បញ្ចុះតម្លៃ / Discount' : 'Discount', visible: hasMoney && !isCompact },
    { key: 'vat', label: isFormal ? 'អាករ ១០% / VAT (10%)' : 'VAT (10%)', visible: hasMoney && (isFormal || docType === 'invoice' || docType === 'purchase_order') },
    { key: 'deliveryFee', label: isFormal ? 'ថ្លៃដឹកជញ្ជូន / Delivery' : 'Delivery Fee', visible: docType === 'invoice' && !isCompact },
    { key: 'grandTotal', label: isFormal ? 'សរុបរួម / Grand Total' : 'Grand Total', visible: hasMoney },
    { key: 'paidAmount', label: isFormal ? 'ប្រាក់បានបង់ / Paid' : 'Paid Amount', visible: docType === 'invoice' || docType === 'pos' || docType === 'customer_statement' },
    { key: 'khrTotal', label: isFormal ? 'សរុបជារៀល / Total (KHR)' : 'Total (KHR)', visible: isFormal || docType === 'pos' },
  ];
}

let blockCounter = 0;
function nextBlockId(type) {
  blockCounter += 1;
  return `${type}_${blockCounter}`;
}

/**
 * Create a new well-formed block with sensible defaults for the given docType.
 */
export function createBlock(type, docType = 'invoice', overrides = {}) {
  const docMeta = DOCUMENT_TYPE_MAP[docType] || DOCUMENT_TYPE_MAP.invoice;
  const presetKey = overrides.presetKey || 'standard';
  const isFormal = presetKey === 'formal_vat';
  const isCompact = presetKey === 'compact';
  const id = overrides.id || nextBlockId(type);

  const defaults = {
    header_brand: {
      alignment: isCompact ? 'center' : 'split',
      showLogo: true,
      showSubtitle: !isCompact,
      showVatTin: isFormal || docType === 'invoice',
      showAddress: true,
      showPhone: true,
      customTitle: isFormal ? docMeta.formalTitle : docMeta.defaultTitle,
    },
    doc_details: {
      columns: isCompact ? 1 : 2,
      fields: defaultDocDetailsFields(docType, presetKey),
    },
    party_info: {
      heading: docMeta.partyLabel || 'Customer / Party',
      showName: true,
      showPhone: true,
      showAddress: !isCompact,
      showNote: !isCompact,
      nameLabel: 'Name',
      phoneLabel: 'Phone',
      addressLabel: 'Address',
      noteLabel: 'Note',
    },
    items_table: {
      skuUnderName: isCompact,
      showRowStripes: !isCompact,
      compact: isCompact,
      columns: defaultItemsColumns(docType, presetKey),
    },
    totals: {
      align: 'right',
      khrRate: 4100,
      fields: defaultTotalsFields(docType, presetKey),
    },
    payment_khqr: {
      showBankInfo: true,
      showKhqr: true,
      alignment: isCompact ? 'center' : 'left',
      bankHeading: isFormal ? 'ព័ត៌មានធនាគារ / Bank Details' : 'Bank & Payment Info',
      khqrLabel: 'Scan to pay via Bakong KHQR',
    },
    terms_notes: {
      heading: isFormal ? 'កំណត់សម្គាល់ និង លក្ខខណ្ឌ / Terms & Notes' : 'Terms & Notes',
      text: isFormal
        ? '* បញ្ជាក់ ៖ សូមពិនិត្យទំនិញ និងបរិមាណឲ្យបានច្បាស់លាស់មុនពេលចុះហត្ថលេខាទទួល។\n* ទំនិញដែលបានទិញរួចមិនអាចប្តូរជាប្រាក់វិញបានទេ (ប្តូរបានក្នុងរយៈពេល ៧ ថ្ងៃសម្រាប់កេសមិនទាន់បើក)។'
        : '* Please verify item quantities and tile shade/batch lot upon delivery.\n* Unopened boxes may be exchanged within 7 days with original receipt.',
      showBorder: !isCompact,
    },
    signatures: {
      columns: isFormal ? 4 : (docType === 'stock_transfer' || docType === 'delivery' ? 4 : 2),
      titles: defaultSignatureTitles(
        docType,
        isFormal ? 4 : (docType === 'stock_transfer' || docType === 'delivery' ? 4 : 2),
        isFormal
      ),
      showDateLine: true,
    },
    free_text: {
      heading: '',
      text: 'Thank you for your business! / សូមអរគុណសម្រាប់ការគាំទ្រ!',
      alignment: 'center',
      fontWeight: 'normal',
    },
    loyalty_points: {
      heading: 'Loyalty & Rewards',
      showTier: true,
      showEarned: true,
      showMultiplier: true,
      showBalance: true,
      showExpiry: true,
    },
  };

  const base = defaults[type] || defaults.free_text;
  const { id: _ignoredId, presetKey: _ignoredPreset, ...restOverrides } = overrides;

  return {
    id,
    type,
    ...base,
    ...restOverrides,
  };
}

/**
 * Build a complete default layout object for any docType + built-in preset.
 */
export function buildDefaultLayout(docType = 'invoice', presetKey = 'standard', company = null) {
  const safeDocType = DOCUMENT_TYPE_MAP[docType] ? docType : 'invoice';
  const preset = BUILTIN_PRESET_MAP[presetKey] || BUILTIN_PRESET_MAP.standard;

  const isPos = safeDocType === 'pos';
  const paperSize = presetKey === 'compact'
    ? '80mm'
    : (isPos && presetKey === 'standard' ? '80mm' : preset.paperSize);

  const effectivePreset = (isPos && presetKey === 'standard') ? 'compact' : presetKey;
  const isInventoryOnly = safeDocType === 'delivery' || safeDocType === 'stock_transfer' || safeDocType === 'stock_adjustment';

  const headerTitle = company?.headerTitle || company?.companyTitle || company?.name || 'KT Ceramic Showroom';
  const headerSubtitle = company?.headerSubtitle || company?.companySubtitle || 'Porcelain Tiles · Sanitaryware · Building Materials';
  const phone = company?.phone || company?.companyPhone || '012 889 456 / 096 554 2100';
  const vatTin = company?.vatTin || company?.taxId || 'K008-902104882';
  const address = company?.address || company?.companyAddress || '#248 Mao Tse Toung Blvd, Sangkat Tumnob Tuek, Phnom Penh';
  const bankInfo = company?.bankInfo || company?.bankDetails || 'ABA Bank: 000 889 456 (KT CERAMIC CO., LTD) · ACLEDA: 3400-029182-14';
  const footerTerms = effectivePreset === 'formal_vat'
    ? '* បញ្ជាក់ ៖ សូមពិនិត្យទំនិញ និងលេខឡូត៍ឲ្យបានត្រឹមត្រូវមុនចុះហត្ថលេខា។\n* Goods sold are exchangeable within 7 days in original unopened packaging.'
    : '* Please check goods and batch numbers upon receipt. Unopened boxes may be exchanged within 7 days.';

  const blocks = [];
  const make = (type, extra = {}) => createBlock(type, safeDocType, {
    id: `${safeDocType}_${presetKey}_${type}_${blocks.length + 1}`,
    presetKey: effectivePreset,
    ...extra,
  });

  blocks.push(make('header_brand'));
  blocks.push(make('doc_details'));

  if (effectivePreset !== 'compact' || !isPos) {
    blocks.push(make('party_info'));
  }

  blocks.push(make('items_table'));

  if (!isInventoryOnly) {
    blocks.push(make('totals'));
  }

  if (!isInventoryOnly && safeDocType !== 'cost_sheet') {
    blocks.push(make('payment_khqr'));
  }

  if (effectivePreset !== 'compact') {
    blocks.push(make('terms_notes', { text: footerTerms }));
    blocks.push(make('signatures'));
  } else {
    blocks.push(make('free_text', {
      text: 'Thank you for shopping with KT Ceramic!\nសូមអរគុណសម្រាប់ការគាំទ្រ!',
      alignment: 'center',
    }));
  }

  return {
    docType: safeDocType,
    presetKey: preset.id,
    paperSize,
    pageMargin: 'normal',
    accentColor: company?.accentColor || preset.accentColor,
    fontSize: preset.fontSize,
    headerTitle,
    headerSubtitle,
    phone,
    vatTin,
    address,
    bankInfo,
    footerTerms,
    blocks,
  };
}

/**
 * Upgrade a saved DB layout (legacy flat columns OR rich block-based layout)
 * into a complete normalized layout object ready for Designer & Renderer.
 */
export function normalizeLayout(raw, docType = 'invoice', company = null) {
  const safeDocType = DOCUMENT_TYPE_MAP[raw?.docType || docType] ? (raw?.docType || docType) : 'invoice';
  const base = buildDefaultLayout(safeDocType, raw?.presetKey || 'standard', company);
  if (!raw || typeof raw !== 'object') return base;

  const parsedExtra = typeof raw.layoutJson === 'string'
    ? (() => { try { return JSON.parse(raw.layoutJson); } catch { return {}; } })()
    : (raw.layout_json && typeof raw.layout_json === 'string'
      ? (() => { try { return JSON.parse(raw.layout_json); } catch { return {}; } })()
      : {});

  const src = { ...raw, ...parsedExtra };
  const hasBlocks = Array.isArray(src.blocks) && src.blocks.length > 0;

  let blocks = hasBlocks
    ? src.blocks.map((b, idx) => ({
      ...createBlock(b.type || 'free_text', safeDocType, { id: b.id || `${b.type || 'block'}_${idx + 1}` }),
      ...b,
    }))
    : base.blocks;

  // Apply legacy boolean toggles when upgrading a pre-designer layout
  if (!hasBlocks) {
    blocks = blocks.map((b) => {
      if (b.type === 'header_brand' && src.showLogo === false) {
        return { ...b, showLogo: false };
      }
      if (b.type === 'items_table' && src.showSku === false && Array.isArray(b.columns)) {
        return { ...b, columns: b.columns.map((c) => (c.key === 'sku' ? { ...c, visible: false } : c)) };
      }
      if (b.type === 'totals' && src.showTaxRow === false && Array.isArray(b.fields)) {
        return { ...b, fields: b.fields.map((f) => (f.key === 'vat' ? { ...f, visible: false } : f)) };
      }
      if (b.type === 'payment_khqr' && src.showKhqr === false) {
        return { ...b, showKhqr: false };
      }
      return b;
    });
    if (src.showSignatureLines === false) {
      blocks = blocks.filter((b) => b.type !== 'signatures');
    }
  }

  return {
    docType: safeDocType,
    presetKey: src.presetKey || base.presetKey,
    paperSize: PAPER_SIZES[src.paperSize] ? src.paperSize : base.paperSize,
    pageMargin: PAGE_MARGINS[src.pageMargin] ? src.pageMargin : base.pageMargin,
    accentColor: src.accentColor || base.accentColor,
    fontSize: Number(src.fontSize) >= 10 && Number(src.fontSize) <= 16 ? Number(src.fontSize) : base.fontSize,
    headerTitle: src.headerTitle ?? src.companyTitle ?? base.headerTitle,
    headerSubtitle: src.headerSubtitle ?? src.companySubtitle ?? base.headerSubtitle,
    phone: src.phone ?? src.companyPhone ?? base.phone,
    vatTin: src.vatTin ?? src.taxId ?? base.vatTin,
    address: src.address ?? src.companyAddress ?? base.address,
    bankInfo: src.bankInfo ?? src.bankDetails ?? base.bankInfo,
    footerTerms: src.footerTerms ?? base.footerTerms,
    blocks,
  };
}

/* ─── 4. Realistic Sample ERP Documents (All 10 Types) ────────────── */

export const SAMPLE_DOCS = {
  invoice: {
    docType: 'invoice',
    docNumber: 'INV-2026-0148',
    date: '2026-12-03',
    status: 'Partially Paid',
    salesperson: 'Sokha Meas',
    paymentTerms: 'Net 7 Days / Bakong KHQR',
    warehouseRoute: 'Showroom Mao Tse Toung → Site',
    customerName: 'Borey Chroy Changvar Construction Co.',
    customerPhone: '017 442 890',
    customerAddress: 'St. 6A, Sangkat Chroy Changvar, Phnom Penh',
    customerNote: 'Deliver before 11:00 AM · Call site engineer Mr. Dara',
    khrRate: 4100,
    subtotal: 1624.0,
    discount: 44.0,
    vat: 158.0,
    deliveryFee: 25.0,
    grandTotal: 1763.0,
    paidAmount: 1000.0,
    loyalty: {
      tier: 'Gold',
      earnedPoints: 264,
      multiplier: 1.5,
      balance: 2450,
      expiresAt: '2027-12-03',
      pendingPayment: false,
    },
    lines: [
      { sku: 'KT-60120-C1', name: 'Calacatta Gold Porcelain Tile 60×120cm', batch: 'SH-A4 / L26', unit: 'Box', qty: 40, unitPrice: 28.5, discount: 20.0, tax: 112.0, lineTotal: 1120.0 },
      { sku: 'KT-FAU-882', name: 'Brushed Brass Tall Basin Mixer Faucet', batch: 'B26-09', unit: 'Set', qty: 4, unitPrice: 78.0, discount: 12.0, tax: 30.0, lineTotal: 300.0 },
      { sku: 'KT-ADH-25K', name: 'C2TE Heavy-Duty Porcelain Tile Adhesive 25kg', batch: 'M26-11', unit: 'Bag', qty: 20, unitPrice: 10.8, discount: 12.0, tax: 16.0, lineTotal: 204.0 },
    ],
  },

  quotation: {
    docType: 'quotation',
    docNumber: 'QT-2026-0082',
    date: '2026-12-03',
    status: 'Valid until 2026-12-17',
    salesperson: 'Chanthy Lim',
    paymentTerms: '50% Deposit, 50% Before Delivery',
    warehouseRoute: 'Phnom Penh Main Warehouse',
    customerName: 'Mr. Vicheka Nhem (Villa Project)',
    customerPhone: '012 661 334',
    customerAddress: 'Borey Peng Huoth Boeung Snor, Villa #18',
    customerNote: 'Includes 5% spare tiles recommended for cutting waste',
    khrRate: 4100,
    subtotal: 2940.0,
    discount: 140.0,
    vat: 280.0,
    deliveryFee: 0,
    grandTotal: 3080.0,
    paidAmount: 0,
    lines: [
      { sku: 'KT-8080-M02', name: 'Statuario Matte Marble Tile 80×80cm', batch: 'SH-B2', unit: 'Box', qty: 60, unitPrice: 32.0, discount: 100.0, tax: 182.0, lineTotal: 1820.0 },
      { sku: 'KT-WC-901', name: 'One-Piece Rimless Tornado Toilet (Soft Close)', batch: 'C26-04', unit: 'Set', qty: 4, unitPrice: 185.0, discount: 40.0, tax: 70.0, lineTotal: 700.0 },
      { sku: 'KT-SHW-405', name: 'Thermostatic Rain Shower Column — Matte Black', batch: 'S26-08', unit: 'Set', qty: 3, unitPrice: 140.0, discount: 0, tax: 28.0, lineTotal: 420.0 },
    ],
  },

  pos: {
    docType: 'pos',
    docNumber: 'POS-2026-0914',
    date: '2026-12-03 14:22',
    status: 'Paid (Bakong KHQR)',
    salesperson: 'Sreymom K.',
    paymentTerms: 'Cash / KHQR',
    warehouseRoute: 'Showroom Counter 1',
    customerName: 'Walk-in Customer',
    customerPhone: '093 221 108',
    customerAddress: '',
    customerNote: '',
    khrRate: 4100,
    subtotal: 68.5,
    discount: 3.5,
    vat: 6.5,
    deliveryFee: 0,
    grandTotal: 71.5,
    paidAmount: 71.5,
    loyalty: {
      tier: 'Silver',
      earnedPoints: 86,
      multiplier: 1.2,
      balance: 740,
      expiresAt: '2027-12-03',
      pendingPayment: false,
    },
    lines: [
      { sku: 'KT-GRT-01', name: 'Epoxy Waterproof Tile Grout — Ivory 2kg', batch: 'G26-10', unit: 'Tub', qty: 3, unitPrice: 14.5, discount: 1.5, tax: 4.2, lineTotal: 42.0 },
      { sku: 'KT-SPC-2MM', name: 'Tile Leveling Clips & Wedges 2mm (100pcs)', batch: 'A26-05', unit: 'Pack', qty: 2, unitPrice: 8.5, discount: 1.0, tax: 1.6, lineTotal: 16.0 },
      { sku: 'KT-TRM-10G', name: 'Aluminum L-Shape Tile Edge Trim 2.4m Gold', batch: 'T26-03', unit: 'Pcs', qty: 2, unitPrice: 5.75, discount: 1.0, tax: 0.7, lineTotal: 10.5 },
    ],
  },

  delivery: {
    docType: 'delivery',
    docNumber: 'DN-2026-0112',
    date: '2026-12-03',
    status: 'Dispatched',
    salesperson: 'Driver: Sophea (Truck 2A-8841)',
    paymentTerms: 'Ref: INV-2026-0148',
    warehouseRoute: 'Sen Sok Warehouse → Chroy Changvar',
    customerName: 'Borey Chroy Changvar Construction Co.',
    customerPhone: '017 442 890',
    customerAddress: 'St. 6A, Sangkat Chroy Changvar, Phnom Penh',
    customerNote: 'Forklift available on site. Inspect tile cartons before unloading.',
    khrRate: 4100,
    subtotal: 0,
    discount: 0,
    vat: 0,
    deliveryFee: 0,
    grandTotal: 0,
    paidAmount: 0,
    lines: [
      { sku: 'KT-60120-C1', name: 'Calacatta Gold Porcelain Tile 60×120cm (1.44 m²/box)', batch: 'SH-A4 / L26', unit: 'Box', qty: 40, unitPrice: 0, discount: 0, tax: 0, lineTotal: 0 },
      { sku: 'KT-FAU-882', name: 'Brushed Brass Tall Basin Mixer Faucet', batch: 'B26-09', unit: 'Set', qty: 4, unitPrice: 0, discount: 0, tax: 0, lineTotal: 0 },
      { sku: 'KT-ADH-25K', name: 'C2TE Heavy-Duty Porcelain Tile Adhesive 25kg', batch: 'M26-11', unit: 'Bag', qty: 20, unitPrice: 0, discount: 0, tax: 0, lineTotal: 0 },
    ],
  },

  stock_transfer: {
    docType: 'stock_transfer',
    docNumber: 'ST-2026-0045',
    date: '2026-12-03',
    status: 'In Transit',
    salesperson: 'Ratha Chhim',
    paymentTerms: 'Internal Transfer',
    warehouseRoute: 'Sen Sok Main WH → Mao Tse Toung Showroom',
    customerName: 'Mao Tse Toung Showroom (WH-02)',
    customerPhone: '012 889 456',
    customerAddress: '#248 Mao Tse Toung Blvd, Phnom Penh',
    customerNote: 'Keep shade lot SH-A4 together for display & customer pickup',
    khrRate: 4100,
    subtotal: 0,
    discount: 0,
    vat: 0,
    deliveryFee: 0,
    grandTotal: 0,
    paidAmount: 0,
    lines: [
      { sku: 'KT-60120-C1', name: 'Calacatta Gold Porcelain Tile 60×120cm', batch: 'SH-A4 / L26', unit: 'Box', qty: 25, unitPrice: 0, discount: 0, tax: 0, lineTotal: 0 },
      { sku: 'KT-3060-W04', name: 'Fluted Matte White Wall Tile 30×60cm', batch: 'SH-W1 / L19', unit: 'Box', qty: 30, unitPrice: 0, discount: 0, tax: 0, lineTotal: 0 },
      { sku: 'KT-MIR-LED8', name: 'Anti-Fog LED Bathroom Mirror 80×60cm', batch: 'E26-11', unit: 'Pcs', qty: 5, unitPrice: 0, discount: 0, tax: 0, lineTotal: 0 },
    ],
  },

  stock_adjustment: {
    docType: 'stock_adjustment',
    docNumber: 'ADJ-2026-0019',
    date: '2026-12-03',
    status: 'Approved',
    salesperson: 'Piseth Touch',
    paymentTerms: 'Monthly Cycle Count',
    warehouseRoute: 'Sen Sok Main Warehouse (WH-01)',
    customerName: 'Sen Sok Main Warehouse — Zone B',
    customerPhone: '096 554 2100',
    customerAddress: 'St. 1986, Khan Sen Sok, Phnom Penh',
    customerNote: 'Breakage write-off during pallet restacking + surplus count reconciliation',
    khrRate: 4100,
    subtotal: 0,
    discount: 0,
    vat: 0,
    deliveryFee: 0,
    grandTotal: 0,
    paidAmount: 0,
    lines: [
      { sku: 'KT-60120-C1', name: 'Calacatta Gold Porcelain Tile 60×120cm (Cracked in transit)', batch: 'SH-A4 / L26', unit: 'Box', qty: -2, unitPrice: 0, discount: 0, tax: 0, lineTotal: 0 },
      { sku: 'KT-GRT-01', name: 'Epoxy Waterproof Tile Grout — Ivory 2kg (Count surplus)', batch: 'G26-10', unit: 'Tub', qty: '+4', unitPrice: 0, discount: 0, tax: 0, lineTotal: 0 },
      { sku: 'KT-WC-901', name: 'One-Piece Rimless Tornado Toilet (Display unit)', batch: 'C26-04', unit: 'Set', qty: -1, unitPrice: 0, discount: 0, tax: 0, lineTotal: 0 },
    ],
  },

  sales_return: {
    docType: 'sales_return',
    docNumber: 'SR-2026-0011',
    date: '2026-12-03',
    status: 'Credited to Account',
    salesperson: 'Sokha Meas',
    paymentTerms: 'Ref: INV-2026-0131',
    warehouseRoute: 'Returned to Mao Tse Toung Showroom',
    customerName: 'Mekong Interior Design Studio',
    customerPhone: '015 778 219',
    customerAddress: 'St. 310, BKK1, Phnom Penh',
    customerNote: 'Unopened boxes inspected — intact shade lot SH-B2',
    khrRate: 4100,
    subtotal: 224.0,
    discount: 0,
    vat: 22.4,
    deliveryFee: 0,
    grandTotal: 246.4,
    paidAmount: 0,
    lines: [
      { sku: 'KT-8080-M02', name: 'Statuario Matte Marble Tile 80×80cm (Unopened)', batch: 'SH-B2', unit: 'Box', qty: 5, unitPrice: 32.0, discount: 0, tax: 16.0, lineTotal: 160.0 },
      { sku: 'KT-ADH-25K', name: 'C2TE Heavy-Duty Porcelain Tile Adhesive 25kg', batch: 'M26-11', unit: 'Bag', qty: 6, unitPrice: 10.67, discount: 0, tax: 6.4, lineTotal: 64.0 },
    ],
  },

  purchase_order: {
    docType: 'purchase_order',
    docNumber: 'PO-2026-0063',
    date: '2026-12-03',
    status: 'Sent to Supplier',
    salesperson: 'Veng Theng',
    paymentTerms: '30% TT Deposit · 70% Against B/L',
    warehouseRoute: 'Foshan Port → Sihanoukville → Sen Sok WH',
    customerName: 'Foshan Nanhai Ceramic Export Co., Ltd.',
    customerPhone: '+86 757 8271 9042',
    customerAddress: 'Huaxia Ceramic Expo City, Nanzhuang, Foshan, China',
    customerNote: 'Ensure single shade lot per SKU and export wooden pallet reinforcement',
    khrRate: 4100,
    subtotal: 14850.0,
    discount: 350.0,
    vat: 1450.0,
    deliveryFee: 850.0,
    grandTotal: 16800.0,
    paidAmount: 5040.0,
    lines: [
      { sku: 'KT-60120-C1', name: 'Calacatta Gold Glazed Porcelain 60×120cm (FOB)', batch: 'NEW-LOT', unit: 'Box', qty: 500, unitPrice: 16.5, discount: 250.0, tax: 800.0, lineTotal: 8250.0 },
      { sku: 'KT-8080-M02', name: 'Statuario Matte Marble Porcelain 80×80cm (FOB)', batch: 'NEW-LOT', unit: 'Box', qty: 300, unitPrice: 17.0, discount: 100.0, tax: 500.0, lineTotal: 5100.0 },
      { sku: 'KT-FAU-882', name: 'Brushed Brass Basin Mixer — Solid Brass Core', batch: 'NEW-LOT', unit: 'Set', qty: 50, unitPrice: 30.0, discount: 0, tax: 150.0, lineTotal: 1500.0 },
    ],
  },

  customer_statement: {
    docType: 'customer_statement',
    docNumber: 'STM-2026-0024',
    date: '2026-12-03',
    status: 'Period: Nov 01 – Dec 03, 2026',
    salesperson: 'Accounts Receivable',
    paymentTerms: 'Net 15 Days',
    warehouseRoute: 'All Branches',
    customerName: 'Borey Chroy Changvar Construction Co.',
    customerPhone: '017 442 890',
    customerAddress: 'St. 6A, Sangkat Chroy Changvar, Phnom Penh',
    customerNote: 'Please remit overdue balance via ABA or Bakong KHQR quoting invoice #.',
    khrRate: 4100,
    subtotal: 4213.0,
    discount: 0,
    vat: 0,
    deliveryFee: 0,
    grandTotal: 1463.0,
    paidAmount: 2750.0,
    lines: [
      { sku: '2026-11-01', name: 'Opening Balance Forward', unit: 'BAL', qty: '$ 650.00', unitPrice: '$ 0.00', lineTotal: 650.0 },
      { sku: '2026-11-12', name: 'Sale Invoice INV-2026-0118', unit: 'INV', qty: '$ 1,800.00', unitPrice: '$ 0.00', lineTotal: 2450.0 },
      { sku: '2026-11-20', name: 'Payment Received — ABA Transfer #9941', unit: 'PAY', qty: '$ 0.00', unitPrice: '$ 1,750.00', lineTotal: 700.0 },
      { sku: '2026-12-03', name: 'Sale Invoice INV-2026-0148', unit: 'INV', qty: '$ 1,763.00', unitPrice: '$ 0.00', lineTotal: 2463.0 },
      { sku: '2026-12-03', name: 'Deposit Received — Bakong KHQR', unit: 'PAY', qty: '$ 0.00', unitPrice: '$ 1,000.00', lineTotal: 1463.0 },
    ],
  },

  cost_sheet: {
    docType: 'cost_sheet',
    docNumber: 'CC-2026-0031',
    date: '2026-12-03',
    status: 'Applied to Catalog',
    salesperson: 'Veng Theng',
    paymentTerms: 'Trading / Tiles & Building Materials',
    warehouseRoute: 'Foshan → Phnom Penh (500 Boxes / 720 m²)',
    customerName: 'Calacatta Gold Porcelain Tile 60×120cm (KT-60120-C1)',
    customerPhone: 'Supplier: Foshan Nanhai Ceramic Export Co.',
    customerAddress: 'Batch: 500 Boxes · 1.44 m²/box · Breakage allowance: 3%',
    customerNote: 'Target Retail Margin: 38% ($28.50/box) · Wholesale Margin: 24% ($23.20/box)',
    khrRate: 4100,
    subtotal: 9825.0,
    discount: 0,
    vat: 982.5,
    deliveryFee: 0,
    grandTotal: 10807.5,
    paidAmount: 0,
    lines: [
      { sku: 'FOB', name: 'Factory Unit Cost (500 Boxes @ $16.50 FOB)', unit: 'Box', qty: 500, unitPrice: 16.5, lineTotal: 8250.0 },
      { sku: 'FRT', name: 'Ocean Freight + Sihanoukville Trucking', unit: 'Lot', qty: 1, unitPrice: 920.0, lineTotal: 920.0 },
      { sku: 'CUS', name: 'Import Customs Duty & Clearance', unit: 'Lot', qty: 1, unitPrice: 410.0, lineTotal: 410.0 },
      { sku: 'BRK', name: 'Handling & 3% Tile Breakage Buffer', unit: 'Lot', qty: 1, unitPrice: 245.0, lineTotal: 245.0 },
    ],
  },
};

/* ─── 5. Pure HTML Block Renderer ─────────────────────────────────── */

function escHtml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmtUsd(val) {
  if (typeof val === 'string' && val.trim().startsWith('$')) return val;
  const n = Number(val);
  if (!Number.isFinite(n)) return '$ 0.00';
  return `$ ${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function fmtKhr(usdVal, rate = 4100) {
  const n = Math.round((Number(usdVal) || 0) * (Number(rate) || 4100));
  return `${n.toLocaleString('en-US')} ៛`;
}

function fmtQty(val) {
  if (typeof val === 'string') return val;
  const n = Number(val);
  if (!Number.isFinite(n)) return '0';
  return Number.isInteger(n) ? String(n) : n.toFixed(2);
}

function nl2br(text) {
  return escHtml(text || '').replace(/\n/g, '<br>');
}

/**
 * Generate crisp, self-contained CSS for the document sheet & print @page.
 */
export function getDocumentStyles(rawLayout, opts = {}) {
  const layout = normalizeLayout(rawLayout, rawLayout?.docType || 'invoice');
  const paperKey = opts.paperSize || layout.paperSize || 'A4';
  const paper = PAPER_SIZES[paperKey] || PAPER_SIZES.A4;
  const isThermal = paper.thermal;
  const accent = layout.accentColor || '#1d4ed8';
  const baseFont = Number(layout.fontSize) || (isThermal ? 11 : 12);
  const effectiveFont = isThermal ? Math.min(baseFont, 11) : baseFont;
  const marginMeta = PAGE_MARGINS[layout.pageMargin] || PAGE_MARGINS.normal;
  const sheetPadding = isThermal ? marginMeta.thermalPadding : marginMeta.sheetPadding;
  const printMarginMm = isThermal ? marginMeta.thermalPrintMm : marginMeta.printMm;
  const blockGap = isThermal ? '12px' : '15px';

  const pageRule = isThermal
    ? `@page { size: ${paper.widthMm}mm auto; margin: ${printMarginMm}mm; }`
    : `@page { size: ${paper.widthMm}mm ${paper.heightMm}mm; margin: ${printMarginMm}mm; }`;

  return `
    ${pageRule}
    .doc-sheet, .doc-sheet * { box-sizing: border-box; }
    .doc-sheet {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Noto Sans Khmer", "Khmer OS Battambang", sans-serif;
      color: #111827;
      background: #ffffff;
      font-size: ${effectiveFont}px;
      line-height: 1.45;
      width: 100%;
      padding: ${sheetPadding};
    }
    .doc-sheet.doc-sheet--page {
      padding: ${sheetPadding};
    }
    @media print {
      .doc-sheet, .doc-sheet.doc-sheet--page {
        padding: 0 !important;
      }
    }
    .doc-block {
      margin-bottom: ${blockGap};
    }
    .doc-block:last-child { margin-bottom: 0; }
    .doc-block-wrap {
      margin-bottom: ${blockGap};
    }
    .doc-block-wrap:last-child { margin-bottom: 0; }
    .doc-block-wrap > .doc-block {
      margin-bottom: 0;
    }
    .doc-muted { color: #6b7280; font-size: ${Math.max(9, effectiveFont - 1.5)}px; }
    .doc-accent { color: ${accent}; }

    /* Header / Brand */
    .doc-hdr {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 12px;
      border-bottom: 2.5px solid ${accent};
      padding-bottom: ${isThermal ? '8px' : '12px'};
    }
    .doc-hdr--center { flex-direction: column; align-items: center; text-align: center; }
    .doc-hdr--left { flex-direction: column; align-items: flex-start; text-align: left; }
    .doc-hdr--right { flex-direction: column; align-items: flex-end; text-align: right; }
    .doc-brand-row { display: flex; align-items: center; gap: 10px; }
    .doc-hdr--center .doc-brand-row { flex-direction: column; gap: 6px; }
    .doc-logo-mark {
      width: ${isThermal ? '30px' : '38px'};
      height: ${isThermal ? '30px' : '38px'};
      border-radius: 8px;
      background: ${accent};
      color: #ffffff;
      font-weight: 800;
      font-size: ${isThermal ? '13px' : '16px'};
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
      overflow: hidden;
    }
    .doc-logo-mark img { width: 100%; height: 100%; object-fit: cover; }
    .doc-co-title { font-size: ${isThermal ? effectiveFont + 3 : effectiveFont + 6}px; font-weight: 800; color: ${accent}; line-height: 1.2; }
    .doc-title-badge {
      font-size: ${isThermal ? effectiveFont + 1 : effectiveFont + 4}px;
      font-weight: 800;
      color: ${accent};
      letter-spacing: 0.03em;
      text-transform: uppercase;
      line-height: 1.25;
    }

    /* Details & Party Boxes */
    .doc-box {
      border: 1px solid #e5e7eb;
      border-radius: 6px;
      padding: ${isThermal ? '6px 8px' : '9px 12px'};
      background: #f9fafb;
    }
    .doc-details-grid {
      display: grid;
      grid-template-columns: ${isThermal ? '1fr' : 'repeat(2, minmax(0, 1fr))'};
      gap: ${isThermal ? '3px' : '4px 18px'};
    }
    .doc-detail-item {
      display: flex;
      justify-content: space-between;
      gap: 8px;
      border-bottom: 1px dashed #e5e7eb;
      padding: 2px 0;
    }
    .doc-detail-item:last-child { border-bottom: none; }
    .doc-detail-lbl { color: #6b7280; font-size: ${Math.max(9, effectiveFont - 1)}px; }
    .doc-detail-val { font-weight: 600; text-align: right; }

    .doc-party-heading {
      font-size: ${Math.max(9, effectiveFont - 1.5)}px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: ${accent};
      margin-bottom: 3px;
    }
    .doc-party-name { font-weight: 700; font-size: ${effectiveFont + 1}px; }

    /* Items Table */
    .doc-table { width: 100%; border-collapse: collapse; }
    .doc-table th {
      background: ${accent};
      color: #ffffff;
      font-weight: 600;
      font-size: ${Math.max(9, effectiveFont - 1.5)}px;
      padding: ${isThermal ? '4px 3px' : '7px 6px'};
      text-align: left;
      white-space: nowrap;
    }
    .doc-table td {
      padding: ${isThermal ? '4px 3px' : '6px 6px'};
      border-bottom: 1px solid #e5e7eb;
      vertical-align: top;
    }
    .doc-table--striped tbody tr:nth-child(even) { background: #f9fafb; }
    .doc-table .num { text-align: right; white-space: nowrap; }
    .doc-table .ctr { text-align: center; white-space: nowrap; }
    .doc-item-sku-sub { display: block; font-size: ${Math.max(8.5, effectiveFont - 2)}px; color: #6b7280; margin-top: 1px; }

    /* Totals */
    .doc-totals-wrap {
      display: flex;
      justify-content: ${isThermal ? 'stretch' : 'flex-end'};
    }
    .doc-totals-box {
      width: ${isThermal ? '100%' : '265px'};
      border: 1px solid #e5e7eb;
      border-radius: 6px;
      padding: 8px 10px;
      background: #ffffff;
    }
    .doc-tot-row {
      display: flex;
      justify-content: space-between;
      gap: 12px;
      padding: 2.5px 0;
    }
    .doc-tot-row--grand {
      font-size: ${effectiveFont + 2.5}px;
      font-weight: 800;
      color: ${accent};
      border-top: 2px solid ${accent};
      margin-top: 4px;
      padding-top: 6px;
    }
    .doc-tot-row--khr {
      font-weight: 700;
      color: #374151;
      font-size: ${Math.max(9.5, effectiveFont - 0.5)}px;
    }

    /* Payment & KHQR */
    .doc-pay-wrap {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      border: 1px solid #e5e7eb;
      border-radius: 6px;
      padding: ${isThermal ? '8px' : '10px 12px'};
      background: #fafafa;
      ${isThermal ? 'flex-direction: column; text-align: center;' : ''}
    }
    .doc-pay-wrap--center { flex-direction: column; text-align: center; }
    .doc-pay-wrap--right { flex-direction: row-reverse; text-align: right; }
    .doc-khqr-box {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      border: 1px solid #d1d5db;
      border-radius: 6px;
      padding: 6px 8px;
      background: #ffffff;
      flex-shrink: 0;
    }
    .doc-khqr-badge {
      width: 46px;
      height: 46px;
      border-radius: 4px;
      border: 1.5px solid #dc2626;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      font-size: 9px;
      font-weight: 800;
      color: #dc2626;
      background: #fef2f2;
      line-height: 1.1;
    }

    /* Terms & Notes */
    .doc-terms {
      padding: ${isThermal ? '6px 0' : '8px 12px'};
      border-left: 3px solid ${accent};
      background: #f9fafb;
      border-radius: 0 6px 6px 0;
      font-size: ${Math.max(9.5, effectiveFont - 1)}px;
    }
    .doc-terms--plain { border-left: none; background: transparent; padding: 4px 0; }
    .doc-terms-heading { font-weight: 700; color: ${accent}; margin-bottom: 3px; }

    /* Loyalty Box */
    .doc-loyalty {
      border: 1px dashed ${accent};
      border-radius: 6px;
      padding: ${isThermal ? '6px 8px' : '8px 12px'};
      background: #f8fafc;
      font-size: ${Math.max(9.5, effectiveFont - 1)}px;
    }
    .doc-loyalty__head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
      font-weight: 700;
      color: ${accent};
      margin-bottom: 4px;
    }
    .doc-loyalty__row {
      display: flex;
      flex-wrap: wrap;
      gap: ${isThermal ? '6px' : '14px'};
      align-items: center;
    }

    /* Signatures */
    .doc-sigs {
      display: grid;
      gap: ${isThermal ? '12px' : '18px'};
      margin-top: ${isThermal ? '16px' : '26px'};
      text-align: center;
    }
    .doc-sig-col { padding-top: ${isThermal ? '20px' : '34px'}; }
    .doc-sig-line {
      border-top: 1px solid #6b7280;
      padding-top: 5px;
      font-weight: 600;
      font-size: ${Math.max(9, effectiveFont - 1)}px;
      color: #374151;
    }
    .doc-sig-date { font-size: ${Math.max(8.5, effectiveFont - 2)}px; color: #9ca3af; margin-top: 2px; }

    /* Free Text */
    .doc-free-text { padding: 4px 2px; }
    .doc-free-heading { font-weight: 700; color: ${accent}; margin-bottom: 2px; }
  `;
}

/**
 * Render a single block to clean HTML (used by both the live interactive
 * Designer canvas and the full-page renderBlocksToHtml pipeline).
 */
export function renderBlockHtml(block, rawLayout, sampleOrLiveData = null, opts = {}) {
  if (!block || !block.type) return '';
  const layout = normalizeLayout(rawLayout, rawLayout?.docType || 'invoice');
  const docType = layout.docType || 'invoice';
  const data = sampleOrLiveData || SAMPLE_DOCS[docType] || SAMPLE_DOCS.invoice;
  const paperKey = opts.paperSize || layout.paperSize || 'A4';
  const paper = PAPER_SIZES[paperKey] || PAPER_SIZES.A4;
  const isThermal = paper.thermal;
  const docMeta = DOCUMENT_TYPE_MAP[docType] || DOCUMENT_TYPE_MAP.invoice;

  switch (block.type) {
    case 'header_brand': {
      const align = isThermal ? 'center' : (block.alignment || 'split');
      const cls = align === 'center' ? 'doc-hdr--center' : align === 'left' ? 'doc-hdr--left' : align === 'right' ? 'doc-hdr--right' : '';
      const initials = (layout.headerTitle || 'KT').trim().split(/\s+/).slice(0, 2).map((w) => w[0] || '').join('').toUpperCase() || 'KT';
      const titleText = block.customTitle || docMeta.defaultTitle;
      const metaBits = [];
      if (block.showPhone !== false && layout.phone) metaBits.push(`Tel: ${escHtml(layout.phone)}`);
      if (block.showVatTin && layout.vatTin) metaBits.push(`VAT TIN: ${escHtml(layout.vatTin)}`);

      return `
        <div class="doc-hdr ${cls}">
          <div class="doc-brand-row">
            ${block.showLogo !== false ? `<div class="doc-logo-mark">${opts.logoUrl ? `<img src="${escHtml(opts.logoUrl)}" alt="Logo" />` : escHtml(initials)}</div>` : ''}
            <div>
              <div class="doc-co-title">${escHtml(layout.headerTitle || 'Company Name')}</div>
              ${block.showSubtitle !== false && layout.headerSubtitle ? `<div class="doc-muted">${escHtml(layout.headerSubtitle)}</div>` : ''}
              ${block.showAddress !== false && layout.address ? `<div class="doc-muted">${escHtml(layout.address)}</div>` : ''}
              ${metaBits.length ? `<div class="doc-muted">${metaBits.join(' · ')}</div>` : ''}
            </div>
          </div>
          <div style="text-align:${align === 'split' ? 'right' : align};">
            <div class="doc-title-badge">${escHtml(titleText)}</div>
            ${data.docNumber ? `<div style="font-weight:700;margin-top:2px;">${escHtml(data.docNumber)}</div>` : ''}
          </div>
        </div>
      `;
    }

    case 'doc_details': {
      const fields = Array.isArray(block.fields) ? block.fields.filter((f) => f.visible !== false) : [];
      if (fields.length === 0) return '<div class="doc-box doc-muted">No document detail fields enabled.</div>';
      const cols = isThermal ? 1 : (Number(block.columns) === 1 ? 1 : 2);
      const valueMap = {
        docNumber: data.docNumber || data.doc_number || '—',
        date: data.date || (data.createdAt ? new Date(data.createdAt).toISOString().slice(0, 10) : '—'),
        status: data.status || 'Confirmed',
        salesperson: data.salesperson || data.preparedBy || '—',
        paymentTerms: data.paymentTerms || data.paymentMethod || '—',
        warehouseRoute: data.warehouseRoute || data.warehouse || '—',
      };
      return `
        <div class="doc-box">
          <div class="doc-details-grid" style="grid-template-columns:repeat(${cols}, minmax(0, 1fr));">
            ${fields.map((f) => `
              <div class="doc-detail-item">
                <span class="doc-detail-lbl">${escHtml(f.label || f.key)}</span>
                <span class="doc-detail-val">${escHtml(valueMap[f.key] ?? '—')}</span>
              </div>
            `).join('')}
          </div>
        </div>
      `;
    }

    case 'party_info': {
      const name = data.customerName || data.supplierName || data.partyName || 'Walk-in Customer';
      const phoneVal = data.customerPhone || data.supplierPhone || data.partyPhone || '';
      const addrVal = data.customerAddress || data.supplierAddress || data.partyAddress || '';
      const noteVal = data.customerNote || data.note || data.notes || '';
      return `
        <div class="doc-box">
          <div class="doc-party-heading">${escHtml(block.heading || docMeta.partyLabel || 'Customer / Party')}</div>
          ${block.showName !== false ? `<div class="doc-party-name">${escHtml(name)}</div>` : ''}
          ${block.showPhone !== false && phoneVal ? `<div class="doc-muted">${block.phoneLabel ? `${escHtml(block.phoneLabel)}: ` : ''}${escHtml(phoneVal)}</div>` : ''}
          ${block.showAddress !== false && addrVal ? `<div class="doc-muted">${block.addressLabel ? `${escHtml(block.addressLabel)}: ` : ''}${escHtml(addrVal)}</div>` : ''}
          ${block.showNote !== false && noteVal ? `<div class="doc-muted" style="margin-top:3px;font-style:italic;">${block.noteLabel ? `${escHtml(block.noteLabel)}: ` : ''}${escHtml(noteVal)}</div>` : ''}
        </div>
      `;
    }

    case 'items_table': {
      const cols = (Array.isArray(block.columns) ? block.columns : defaultItemsColumns(docType))
        .filter((c) => c.visible !== false);
      const lines = Array.isArray(data.lines) ? data.lines : [];
      if (cols.length === 0) return '<div class="doc-box doc-muted">Enable at least one column in Items Table.</div>';

      const cellClass = (c) => (c.align === 'right' ? 'num' : c.align === 'center' ? 'ctr' : '');
      const renderCell = (col, line, idx) => {
        switch (col.key) {
          case 'no': return escHtml(idx + 1);
          case 'sku': return `<span class="doc-muted">${escHtml(line.sku || '')}</span>`;
          case 'description': {
            const skuLine = block.skuUnderName && line.sku
              ? `<span class="doc-item-sku-sub">${escHtml(line.sku)}${line.batch ? ` · ${escHtml(line.batch)}` : ''}</span>`
              : '';
            return `<strong>${escHtml(line.name || line.description || line.sku || 'Item')}</strong>${skuLine}`;
          }
          case 'batch': return `<span class="doc-muted">${escHtml(line.batch || line.lot || '—')}</span>`;
          case 'unit': return escHtml(line.unit || 'pcs');
          case 'qty': return escHtml(fmtQty(line.qty));
          case 'price': return escHtml(fmtUsd(line.unitPrice ?? line.price ?? 0));
          case 'discount': return escHtml(fmtUsd(line.discount ?? 0));
          case 'tax': return escHtml(fmtUsd(line.tax ?? 0));
          case 'subtotal': return `<strong>${escHtml(fmtUsd(line.lineTotal ?? line.subtotal ?? 0))}</strong>`;
          default: return escHtml(line[col.key] ?? '');
        }
      };

      const stripeCls = block.showRowStripes !== false ? 'doc-table--striped' : '';
      return `
        <table class="doc-table ${stripeCls}">
          <thead>
            <tr>
              ${cols.map((c) => `<th class="${cellClass(c)}">${escHtml(c.label || c.key)}</th>`).join('')}
            </tr>
          </thead>
          <tbody>
            ${lines.map((line, idx) => `
              <tr>
                ${cols.map((c) => `<td class="${cellClass(c)}">${renderCell(c, line, idx)}</td>`).join('')}
              </tr>
            `).join('')}
          </tbody>
        </table>
      `;
    }

    case 'totals': {
      const fields = Array.isArray(block.fields) ? block.fields.filter((f) => f.visible !== false) : [];
      if (fields.length === 0) return '';
      const khrRate = Number(opts.khrRate || block.khrRate || data.khrRate || 4100);
      const grand = Number(data.grandTotal ?? data.totalUsd ?? data.total ?? 0);
      const valueMap = {
        subtotal: fmtUsd(data.subtotal ?? grand),
        discount: `- ${fmtUsd(data.discount ?? 0)}`,
        vat: fmtUsd(data.vat ?? data.taxTotal ?? 0),
        deliveryFee: fmtUsd(data.deliveryFee ?? 0),
        grandTotal: fmtUsd(grand),
        paidAmount: fmtUsd(data.paidAmount ?? 0),
        khrTotal: fmtKhr(grand, khrRate),
      };

      return `
        <div class="doc-totals-wrap">
          <div class="doc-totals-box">
            ${fields.map((f) => {
              const cls = f.key === 'grandTotal'
                ? 'doc-tot-row doc-tot-row--grand'
                : f.key === 'khrTotal'
                  ? 'doc-tot-row doc-tot-row--khr'
                  : 'doc-tot-row';
              return `
                <div class="${cls}">
                  <span>${escHtml(f.label || f.key)}</span>
                  <span>${escHtml(valueMap[f.key] ?? '$ 0.00')}</span>
                </div>
              `;
            }).join('')}
          </div>
        </div>
      `;
    }

    case 'payment_khqr': {
      const showBank = block.showBankInfo !== false && Boolean(layout.bankInfo);
      const showKhqr = block.showKhqr !== false;
      if (!showBank && !showKhqr) return '';
      const align = isThermal ? 'center' : (block.alignment || 'left');
      const alignCls = align === 'center' ? 'doc-pay-wrap--center' : align === 'right' ? 'doc-pay-wrap--right' : '';
      const khqrAccount = opts.khqr?.khqrAccountId || 'ktceramic@aclb';
      const khqrMerchant = opts.khqr?.khqrMerchantName || opts.khqr?.merchantName || layout.headerTitle || 'KT Ceramic';
      const qrVisual = opts.khqrDataUrl
        ? `<img src="${opts.khqrDataUrl}" alt="Bakong KHQR" style="width:68px;height:68px;object-fit:contain;display:block;border-radius:4px;border:1px solid #e5e7eb;background:#fff;padding:2px;" />`
        : '<div class="doc-khqr-badge">KHQR<br><span style="font-size:7px;font-weight:600;">BAKONG</span></div>';

      return `
        <div class="doc-pay-wrap ${alignCls}">
          ${showBank ? `
            <div>
              <div style="font-weight:700;margin-bottom:2px;" class="doc-accent">${escHtml(block.bankHeading || 'Bank & Payment Info')}</div>
              <div class="doc-muted">${nl2br(layout.bankInfo)}</div>
            </div>
          ` : '<div></div>'}
          ${showKhqr ? `
            <div class="doc-khqr-box">
              ${qrVisual}
              <div style="text-align:left;">
                <div style="font-weight:700;font-size:10px;">${escHtml(block.khqrLabel || 'Scan to pay via Bakong KHQR')}</div>
                <div class="doc-muted">${escHtml(khqrMerchant)}</div>
                <div class="doc-muted">${escHtml(khqrAccount)}</div>
              </div>
            </div>
          ` : ''}
        </div>
      `;
    }

    case 'terms_notes': {
      const text = block.text ?? layout.footerTerms ?? '';
      if (!text && !block.heading) return '';
      const cls = block.showBorder === false ? 'doc-terms doc-terms--plain' : 'doc-terms';
      return `
        <div class="${cls}">
          ${block.heading ? `<div class="doc-terms-heading">${escHtml(block.heading)}</div>` : ''}
          <div>${nl2br(text)}</div>
        </div>
      `;
    }

    case 'signatures': {
      const count = Math.min(4, Math.max(2, Number(block.columns) || 2));
      const fallback = defaultSignatureTitles(docType, count, false);
      const titles = Array.from({ length: count }, (_, i) => (Array.isArray(block.titles) && block.titles[i]) || fallback[i] || `Signature ${i + 1}`);
      return `
        <div class="doc-sigs" style="grid-template-columns:repeat(${count}, minmax(0, 1fr));">
          ${titles.map((title) => `
            <div class="doc-sig-col">
              <div class="doc-sig-line">${escHtml(title)}</div>
              ${block.showDateLine !== false ? '<div class="doc-sig-date">Date: ____ / ____ / ______</div>' : ''}
            </div>
          `).join('')}
        </div>
      `;
    }

    case 'free_text': {
      const align = block.alignment || 'left';
      const weight = block.fontWeight === 'bold' ? '700' : '400';
      return `
        <div class="doc-free-text" style="text-align:${escHtml(align)};font-weight:${weight};">
          ${block.heading ? `<div class="doc-free-heading">${escHtml(block.heading)}</div>` : ''}
          <div>${nl2br(block.text || '')}</div>
        </div>
      `;
    }

    case 'loyalty_points': {
      const info = data.loyalty || {
        tier: 'Silver',
        earnedPoints: 0,
        multiplier: 1,
        balance: 0,
        expiresAt: '',
        pendingPayment: false,
      };
      const items = [];
      if (block.showEarned !== false) {
        const earnedStr = info.pendingPayment
          ? `Pending payment (+${Number(info.earnedPoints || 0).toLocaleString()} pts)`
          : `+${Number(info.earnedPoints || 0).toLocaleString()} pts`;
        const multStr = block.showMultiplier !== false && Number(info.multiplier || 1) > 1
          ? ` (${Number(info.multiplier)}×)`
          : '';
        items.push(`<span>Earned: <strong>${escHtml(earnedStr + multStr)}</strong></span>`);
      }
      if (block.showBalance !== false) {
        items.push(`<span>Balance: <strong>${escHtml(Number(info.balance || 0).toLocaleString())} pts</strong></span>`);
      }
      if (block.showExpiry !== false && info.expiresAt) {
        items.push(`<span class="doc-muted">Expires: ${escHtml(info.expiresAt)}</span>`);
      }
      if (items.length === 0 && block.showTier === false) return '';
      return `
        <div class="doc-loyalty">
          <div class="doc-loyalty__head">
            <span>★ ${escHtml(block.heading || 'Loyalty & Rewards')}</span>
            ${block.showTier !== false && info.tier ? `<span>Tier: ${escHtml(info.tier)}</span>` : ''}
          </div>
          ${items.length > 0 ? `<div class="doc-loyalty__row">${items.join('')}</div>` : ''}
        </div>
      `;
    }

    default:
      return '';
  }
}

/**
 * Render an entire block-based layout + data payload to crisp, self-contained
 * HTML ready for BOTH the live Designer canvas AND PrintPreviewModal.
 */
export function renderBlocksToHtml(rawLayout, sampleOrLiveData = null, opts = {}) {
  const layout = normalizeLayout(rawLayout, rawLayout?.docType || 'invoice');
  const docType = layout.docType || 'invoice';
  const data = sampleOrLiveData || SAMPLE_DOCS[docType] || SAMPLE_DOCS.invoice;
  const css = getDocumentStyles(layout, opts);

  const blocksHtml = (layout.blocks || []).map((block) => {
    const inner = renderBlockHtml(block, layout, data, opts);
    if (!inner) return '';
    const isSelected = opts.selectedBlockId && opts.selectedBlockId === block.id;
    const outlineStyle = isSelected ? 'outline:2px solid #2563eb;outline-offset:4px;border-radius:4px;' : '';
    return `<div class="doc-block" data-block-id="${escHtml(block.id)}" data-block-type="${escHtml(block.type)}" style="${outlineStyle}">${inner}</div>`;
  }).join('\n');

  if (opts.fragment) {
    return `<style>${css}</style><div class="doc-sheet">${blocksHtml}</div>`;
  }

  const title = opts.title || data.docNumber || DOCUMENT_TYPE_MAP[docType]?.label || 'Document';
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${escHtml(title)}</title>
  <style>
    html, body { margin: 0; padding: 0; background: #ffffff; }
    ${css}
  </style>
</head>
<body>
  <div class="doc-sheet doc-sheet--page">
    ${blocksHtml}
  </div>
</body>
</html>`;
}
