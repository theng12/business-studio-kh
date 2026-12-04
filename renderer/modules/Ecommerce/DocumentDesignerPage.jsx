import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAppStore } from '../../store/index.js';
import { PageHeader } from '../../components/PageHeader.jsx';
import { Badge, Button, Input, Modal, Select } from '../../components/ui.jsx';
import { NoCompanyState } from '../Companies/NoCompanyState.jsx';
import {
  BLOCK_CATALOG,
  BLOCK_CATALOG_MAP,
  BUILTIN_PRESETS,
  DOCUMENT_TYPES,
  DOCUMENT_TYPE_MAP,
  PAGE_MARGINS,
  PAPER_SIZES,
  SAMPLE_DOCS,
  buildDefaultLayout,
  createBlock,
  getDocumentStyles,
  normalizeLayout,
  renderBlockHtml,
  renderBlocksToHtml,
} from '../../lib/documentTemplates.js';
import './documentDesigner.css';

const PAPER_SIZE_KEYS = ['A4', 'A5', '80mm', '58mm'];

const ACCENT_SWATCHES = [
  '#111827',
  '#1e3a8a',
  '#2563eb',
  '#0f766e',
  '#047857',
  '#b45309',
  '#991b1b',
  '#6d28d9',
];

const MAX_HISTORY = 50;

function serializeLayout(layout) {
  try {
    return JSON.stringify(layout || null);
  } catch {
    return '';
  }
}

function isEditableElement(el) {
  if (!el) return false;
  const tag = el.tagName?.toLowerCase();
  return tag === 'input' || tag === 'textarea' || tag === 'select' || el.isContentEditable;
}

/* ─── Live Print Preview Modal (renders block HTML + isolated print) ─── */

function DesignerPrintPreviewModal({ open, onClose, layout, sampleDoc, khqr, khqrDataUrl }) {
  const html = useMemo(() => {
    if (!open || !layout) return '';
    return renderBlocksToHtml(layout, sampleDoc, { khqr, khqrDataUrl });
  }, [open, layout, sampleDoc, khqr, khqrDataUrl]);

  const paperMeta = PAPER_SIZES[layout?.paperSize] || PAPER_SIZES.A4;
  const docMeta = DOCUMENT_TYPE_MAP[layout?.docType] || DOCUMENT_TYPE_MAP.invoice;

  function handlePrint() {
    if (!html) return;
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);
    const idoc = iframe.contentWindow?.document;
    if (!idoc) {
      document.body.removeChild(iframe);
      return;
    }
    idoc.open();
    idoc.write(html);
    idoc.close();
    setTimeout(() => {
      try {
        iframe.contentWindow.focus();
        iframe.contentWindow.print();
      } finally {
        setTimeout(() => {
          if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
        }, 1500);
      }
    }, 150);
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Test Print Preview — ${docMeta.label} (${paperMeta.label})`}
      size="xl"
      confirmOnDirty={false}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingBottom: 10, borderBottom: '1px solid var(--c-border)' }}>
          <div style={{ fontSize: 12, color: 'var(--c-text-muted)' }}>
            Paper: <strong>{paperMeta.label}</strong> ({paperMeta.description}) · Live preview of your current layout
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <Button onClick={onClose}>Close</Button>
            <Button variant="primary" onClick={handlePrint}>Print Document</Button>
          </div>
        </div>
        <div style={{ background: '#e5e7eb', borderRadius: 8, padding: 20, display: 'flex', justifyContent: 'center', alignItems: 'flex-start', maxHeight: '66vh', overflow: 'auto' }}>
          <iframe
            title="Live Document Print Preview"
            srcDoc={html}
            style={{
              width: paperMeta.previewPx,
              minHeight: paperMeta.thermal ? 440 : 620,
              background: '#ffffff',
              border: 'none',
              borderRadius: 4,
              boxShadow: '0 6px 22px rgba(0,0,0,0.14)',
            }}
          />
        </div>
      </div>
    </Modal>
  );
}

/* ─── Right Column: Contextual Block Inspector ───────────────────────── */

function BlockInspector({ block, onPatchBlock }) {
  if (!block) return null;

  switch (block.type) {
    case 'header_brand':
      return (
        <>
          <div className="doc-insp-section">
            <div className="doc-insp-section__title">Header Layout</div>
            <div className="doc-insp-field">
              <span className="doc-insp-label">Alignment</span>
              <div className="doc-pill-group" style={{ width: '100%' }}>
                {[
                  { id: 'split', label: 'Split' },
                  { id: 'left', label: 'Left' },
                  { id: 'center', label: 'Center' },
                  { id: 'right', label: 'Right' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className={`doc-pill ${(block.alignment || 'split') === opt.id ? 'doc-pill--active' : ''}`}
                    style={{ flex: 1 }}
                    onClick={() => onPatchBlock({ alignment: opt.id })}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
            <label className="doc-insp-field">
              <span className="doc-insp-label">Document Title Override</span>
              <Input
                value={block.customTitle || ''}
                onChange={(e) => onPatchBlock({ customTitle: e.target.value })}
                placeholder="Leave blank for default title"
              />
            </label>
          </div>
          <div className="doc-insp-section">
            <div className="doc-insp-section__title">Visible Elements</div>
            <label className="doc-check-row">
              <input type="checkbox" checked={block.showLogo !== false} onChange={(e) => onPatchBlock({ showLogo: e.target.checked })} />
              Show Logo Mark
            </label>
            <label className="doc-check-row">
              <input type="checkbox" checked={block.showSubtitle !== false} onChange={(e) => onPatchBlock({ showSubtitle: e.target.checked })} />
              Show Company Subtitle
            </label>
            <label className="doc-check-row">
              <input type="checkbox" checked={block.showVatTin !== false} onChange={(e) => onPatchBlock({ showVatTin: e.target.checked })} />
              Show VAT TIN
            </label>
            <label className="doc-check-row">
              <input type="checkbox" checked={block.showPhone !== false} onChange={(e) => onPatchBlock({ showPhone: e.target.checked })} />
              Show Phone
            </label>
            <label className="doc-check-row">
              <input type="checkbox" checked={block.showAddress !== false} onChange={(e) => onPatchBlock({ showAddress: e.target.checked })} />
              Show Address
            </label>
          </div>
        </>
      );

    case 'doc_details': {
      const fields = Array.isArray(block.fields) ? block.fields : [];
      const updateField = (idx, patch) => {
        const next = fields.map((f, i) => (i === idx ? { ...f, ...patch } : f));
        onPatchBlock({ fields: next });
      };
      return (
        <>
          <div className="doc-insp-section">
            <div className="doc-insp-section__title">Layout</div>
            <div className="doc-pill-group" style={{ width: '100%' }}>
              {[1, 2].map((cols) => (
                <button
                  key={cols}
                  type="button"
                  className={`doc-pill ${(Number(block.columns) || 2) === cols ? 'doc-pill--active' : ''}`}
                  style={{ flex: 1 }}
                  onClick={() => onPatchBlock({ columns: cols })}
                >
                  {cols} {cols === 1 ? 'Column' : 'Columns'}
                </button>
              ))}
            </div>
          </div>
          <div className="doc-insp-section">
            <div className="doc-insp-section__title">Fields &amp; Labels</div>
            {fields.map((f, idx) => (
              <div key={f.key || idx} className="doc-col-row">
                <input
                  type="checkbox"
                  checked={f.visible !== false}
                  onChange={(e) => updateField(idx, { visible: e.target.checked })}
                  aria-label={`Show ${f.key}`}
                />
                <Input
                  value={f.label || ''}
                  onChange={(e) => updateField(idx, { label: e.target.value })}
                  placeholder={f.key}
                />
              </div>
            ))}
          </div>
        </>
      );
    }

    case 'party_info':
      return (
        <>
          <div className="doc-insp-section">
            <div className="doc-insp-section__title">Section Heading</div>
            <Input
              value={block.heading || ''}
              onChange={(e) => onPatchBlock({ heading: e.target.value })}
              placeholder="Bill To / អតិថិជន"
            />
          </div>
          <div className="doc-insp-section">
            <div className="doc-insp-section__title">Visible Fields &amp; Labels</div>
            <div className="doc-col-row">
              <input type="checkbox" checked={block.showName !== false} onChange={(e) => onPatchBlock({ showName: e.target.checked })} />
              <Input value={block.nameLabel || ''} onChange={(e) => onPatchBlock({ nameLabel: e.target.value })} placeholder="Name label" />
            </div>
            <div className="doc-col-row">
              <input type="checkbox" checked={block.showPhone !== false} onChange={(e) => onPatchBlock({ showPhone: e.target.checked })} />
              <Input value={block.phoneLabel || ''} onChange={(e) => onPatchBlock({ phoneLabel: e.target.value })} placeholder="Phone label" />
            </div>
            <div className="doc-col-row">
              <input type="checkbox" checked={block.showAddress !== false} onChange={(e) => onPatchBlock({ showAddress: e.target.checked })} />
              <Input value={block.addressLabel || ''} onChange={(e) => onPatchBlock({ addressLabel: e.target.value })} placeholder="Address label" />
            </div>
            <div className="doc-col-row">
              <input type="checkbox" checked={block.showNote === true} onChange={(e) => onPatchBlock({ showNote: e.target.checked })} />
              <Input value={block.noteLabel || ''} onChange={(e) => onPatchBlock({ noteLabel: e.target.value })} placeholder="Note label" />
            </div>
          </div>
        </>
      );

    case 'items_table': {
      const columns = Array.isArray(block.columns) ? block.columns : [];
      const updateCol = (idx, patch) => {
        const next = columns.map((c, i) => (i === idx ? { ...c, ...patch } : c));
        onPatchBlock({ columns: next });
      };
      return (
        <>
          <div className="doc-insp-section">
            <div className="doc-insp-section__title">Table Options</div>
            <label className="doc-check-row">
              <input
                type="checkbox"
                checked={block.skuUnderName === true}
                onChange={(e) => onPatchBlock({ skuUnderName: e.target.checked })}
              />
              Show SKU under product name
            </label>
            <label className="doc-check-row">
              <input
                type="checkbox"
                checked={block.showRowStripes !== false}
                onChange={(e) => onPatchBlock({ showRowStripes: e.target.checked })}
              />
              Alternating row stripes
            </label>
            <label className="doc-check-row">
              <input
                type="checkbox"
                checked={block.compact === true}
                onChange={(e) => onPatchBlock({ compact: e.target.checked })}
              />
              Compact row padding
            </label>
          </div>
          <div className="doc-insp-section">
            <div className="doc-insp-section__title">Columns &amp; Labels</div>
            {columns.map((col, idx) => (
              <div key={col.key || idx} className="doc-col-row">
                <input
                  type="checkbox"
                  checked={col.visible !== false}
                  onChange={(e) => updateCol(idx, { visible: e.target.checked })}
                  aria-label={`Show ${col.key} column`}
                />
                <Input
                  value={col.label || ''}
                  onChange={(e) => updateCol(idx, { label: e.target.value })}
                  placeholder={col.key}
                />
              </div>
            ))}
          </div>
        </>
      );
    }

    case 'totals': {
      const fields = Array.isArray(block.fields) ? block.fields : [];
      const updateField = (idx, patch) => {
        const next = fields.map((f, i) => (i === idx ? { ...f, ...patch } : f));
        onPatchBlock({ fields: next });
      };
      return (
        <>
          <div className="doc-insp-section">
            <div className="doc-insp-section__title">Summary Options</div>
            <div className="doc-insp-field">
              <span className="doc-insp-label">Alignment</span>
              <div className="doc-pill-group" style={{ width: '100%' }}>
                {[
                  { id: 'left', label: 'Left' },
                  { id: 'right', label: 'Right' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className={`doc-pill ${(block.align || 'right') === opt.id ? 'doc-pill--active' : ''}`}
                    style={{ flex: 1 }}
                    onClick={() => onPatchBlock({ align: opt.id })}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
            <label className="doc-insp-field">
              <span className="doc-insp-label">KHR Exchange Rate (per $1)</span>
              <Input
                type="number"
                min="1000"
                step="50"
                value={block.khrRate ?? 4100}
                onChange={(e) => onPatchBlock({ khrRate: Number(e.target.value) || 4100 })}
              />
            </label>
          </div>
          <div className="doc-insp-section">
            <div className="doc-insp-section__title">Rows &amp; Labels</div>
            {fields.map((f, idx) => (
              <div key={f.key || idx} className="doc-col-row">
                <input
                  type="checkbox"
                  checked={f.visible !== false}
                  onChange={(e) => updateField(idx, { visible: e.target.checked })}
                  aria-label={`Show ${f.key}`}
                />
                <Input
                  value={f.label || ''}
                  onChange={(e) => updateField(idx, { label: e.target.value })}
                  placeholder={f.key}
                />
              </div>
            ))}
          </div>
        </>
      );
    }

    case 'payment_khqr':
      return (
        <>
          <div className="doc-insp-section">
            <div className="doc-insp-section__title">Payment &amp; KHQR Display</div>
            <div className="doc-insp-field">
              <span className="doc-insp-label">Alignment</span>
              <div className="doc-pill-group" style={{ width: '100%' }}>
                {[
                  { id: 'split', label: 'Split' },
                  { id: 'left', label: 'Left' },
                  { id: 'center', label: 'Center' },
                  { id: 'right', label: 'Right' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className={`doc-pill ${(block.alignment || 'split') === opt.id ? 'doc-pill--active' : ''}`}
                    style={{ flex: 1 }}
                    onClick={() => onPatchBlock({ alignment: opt.id })}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
            <label className="doc-check-row">
              <input type="checkbox" checked={block.showBankInfo !== false} onChange={(e) => onPatchBlock({ showBankInfo: e.target.checked })} />
              Show Bank Info
            </label>
            <label className="doc-check-row">
              <input type="checkbox" checked={block.showKhqr !== false} onChange={(e) => onPatchBlock({ showKhqr: e.target.checked })} />
              Show Bakong KHQR Box
            </label>
          </div>
          <div className="doc-insp-section">
            <div className="doc-insp-section__title">Labels</div>
            <label className="doc-insp-field">
              <span className="doc-insp-label">Bank Section Heading</span>
              <Input
                value={block.bankHeading || ''}
                onChange={(e) => onPatchBlock({ bankHeading: e.target.value })}
                placeholder="Bank & Payment Details"
              />
            </label>
            <label className="doc-insp-field">
              <span className="doc-insp-label">KHQR Caption</span>
              <Input
                value={block.khqrLabel || ''}
                onChange={(e) => onPatchBlock({ khqrLabel: e.target.value })}
                placeholder="Scan to pay via Bakong KHQR"
              />
            </label>
          </div>
        </>
      );

    case 'terms_notes':
      return (
        <div className="doc-insp-section">
          <div className="doc-insp-section__title">Terms &amp; Notes</div>
          <label className="doc-insp-field">
            <span className="doc-insp-label">Heading</span>
            <Input
              value={block.heading || ''}
              onChange={(e) => onPatchBlock({ heading: e.target.value })}
              placeholder="Terms & Conditions / លក្ខខណ្ឌ"
            />
          </label>
          <label className="doc-insp-field">
            <span className="doc-insp-label">Content (English &amp; ខ្មែរ)</span>
            <textarea
              className="doc-insp-textarea"
              rows={5}
              value={block.text ?? ''}
              onChange={(e) => onPatchBlock({ text: e.target.value })}
              placeholder="Enter warranty notes, return policy, or thank-you message…"
            />
          </label>
          <label className="doc-check-row">
            <input type="checkbox" checked={block.showBorder !== false} onChange={(e) => onPatchBlock({ showBorder: e.target.checked })} />
            Show subtle border box
          </label>
        </div>
      );

    case 'signatures': {
      const count = Math.min(4, Math.max(2, Number(block.columns) || 2));
      const titles = Array.from({ length: count }, (_, i) => (Array.isArray(block.titles) && block.titles[i]) || `Signature ${i + 1}`);
      const handleColumnChange = (nextCols) => {
        const nextTitles = Array.from({ length: nextCols }, (_, i) => (Array.isArray(block.titles) && block.titles[i]) || `Signature ${i + 1}`);
        onPatchBlock({ columns: nextCols, titles: nextTitles });
      };
      const handleTitleChange = (idx, val) => {
        const nextTitles = titles.map((t, i) => (i === idx ? val : t));
        onPatchBlock({ titles: nextTitles });
      };
      return (
        <>
          <div className="doc-insp-section">
            <div className="doc-insp-section__title">Signature Columns</div>
            <div className="doc-pill-group" style={{ width: '100%' }}>
              {[2, 3, 4].map((n) => (
                <button
                  key={n}
                  type="button"
                  className={`doc-pill ${count === n ? 'doc-pill--active' : ''}`}
                  style={{ flex: 1 }}
                  onClick={() => handleColumnChange(n)}
                >
                  {n} Columns
                </button>
              ))}
            </div>
            <label className="doc-check-row">
              <input type="checkbox" checked={block.showDateLine !== false} onChange={(e) => onPatchBlock({ showDateLine: e.target.checked })} />
              Show date line under signature
            </label>
          </div>
          <div className="doc-insp-section">
            <div className="doc-insp-section__title">Signature Titles</div>
            {titles.map((title, idx) => (
              <label key={idx} className="doc-insp-field">
                <span className="doc-insp-label">Line {idx + 1}</span>
                <Input
                  value={title}
                  onChange={(e) => handleTitleChange(idx, e.target.value)}
                  placeholder={`Signature ${idx + 1}`}
                />
              </label>
            ))}
          </div>
        </>
      );
    }

    case 'free_text':
      return (
        <div className="doc-insp-section">
          <div className="doc-insp-section__title">Free Text Block</div>
          <label className="doc-insp-field">
            <span className="doc-insp-label">Heading (Optional)</span>
            <Input
              value={block.heading || ''}
              onChange={(e) => onPatchBlock({ heading: e.target.value })}
              placeholder="Notice / សម្គាល់"
            />
          </label>
          <label className="doc-insp-field">
            <span className="doc-insp-label">Text Content (English &amp; ខ្មែរ)</span>
            <textarea
              className="doc-insp-textarea"
              rows={5}
              value={block.text ?? ''}
              onChange={(e) => onPatchBlock({ text: e.target.value })}
              placeholder="Add custom announcement, greeting, or instructions…"
            />
          </label>
          <div className="doc-insp-field">
            <span className="doc-insp-label">Alignment</span>
            <div className="doc-pill-group" style={{ width: '100%' }}>
              {[
                { id: 'left', label: 'Left' },
                { id: 'center', label: 'Center' },
                { id: 'right', label: 'Right' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={`doc-pill ${(block.alignment || 'left') === opt.id ? 'doc-pill--active' : ''}`}
                  style={{ flex: 1 }}
                  onClick={() => onPatchBlock({ alignment: opt.id })}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
          <div className="doc-insp-field">
            <span className="doc-insp-label">Weight</span>
            <div className="doc-pill-group" style={{ width: '100%' }}>
              {[
                { id: 'normal', label: 'Normal' },
                { id: 'bold', label: 'Bold' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={`doc-pill ${(block.fontWeight || 'normal') === opt.id ? 'doc-pill--active' : ''}`}
                  style={{ flex: 1 }}
                  onClick={() => onPatchBlock({ fontWeight: opt.id })}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      );

    case 'loyalty_points':
      return (
        <div className="doc-insp-section">
          <div className="doc-insp-section__title">Loyalty Points Block</div>
          <label className="doc-insp-field">
            <span className="doc-insp-label">Heading</span>
            <Input
              value={block.heading || ''}
              onChange={(e) => onPatchBlock({ heading: e.target.value })}
              placeholder="Loyalty & Rewards"
            />
          </label>
          <label className="doc-check-row">
            <input type="checkbox" checked={block.showTier !== false} onChange={(e) => onPatchBlock({ showTier: e.target.checked })} />
            Show Membership Tier
          </label>
          <label className="doc-check-row">
            <input type="checkbox" checked={block.showEarned !== false} onChange={(e) => onPatchBlock({ showEarned: e.target.checked })} />
            Show Points Earned on Invoice
          </label>
          <label className="doc-check-row">
            <input type="checkbox" checked={block.showMultiplier !== false} onChange={(e) => onPatchBlock({ showMultiplier: e.target.checked })} />
            Show Applied Multiplier (×)
          </label>
          <label className="doc-check-row">
            <input type="checkbox" checked={block.showBalance !== false} onChange={(e) => onPatchBlock({ showBalance: e.target.checked })} />
            Show Customer Point Balance
          </label>
          <label className="doc-check-row">
            <input type="checkbox" checked={block.showExpiry !== false} onChange={(e) => onPatchBlock({ showExpiry: e.target.checked })} />
            Show Points Expiry Date
          </label>
        </div>
      );

    default:
      return null;
  }
}

/* ─── Main 3-Column Document Designer Page ───────────────────────────── */

export function DocumentDesignerPage() {
  const activeCompanyId = useAppStore((s) => s.activeCompanyId);
  const companies = useAppStore((s) => s.companies);
  const addToast = useAppStore((s) => s.addToast);

  const activeCompany = useMemo(
    () => (Array.isArray(companies) ? companies.find((c) => c.id === activeCompanyId) || null : null),
    [companies, activeCompanyId]
  );

  const [docType, setDocType] = useState('invoice');
  const [layouts, setLayouts] = useState([]);
  const [khqr, setKhqr] = useState(null);
  const [khqrDataUrl, setKhqrDataUrl] = useState('');
  const [presets, setPresets] = useState([]);
  const [draft, setDraft] = useState(null);
  const [savedSnapshot, setSavedSnapshot] = useState('');
  const [selectedBlockId, setSelectedBlockId] = useState(null);

  // Undo / Redo history
  const [past, setPast] = useState([]);
  const [future, setFuture] = useState([]);

  // UI popovers & modals
  const [presetsOpen, setPresetsOpen] = useState(false);
  const [savePresetOpen, setSavePresetOpen] = useState(false);
  const [presetName, setPresetName] = useState('');
  const [presetIsDefault, setPresetIsDefault] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testPrintOpen, setTestPrintOpen] = useState(false);

  const presetsRef = useRef(null);

  const loadBaseData = useCallback(async () => {
    if (!activeCompanyId) return;
    const [list, settings] = await Promise.all([
      window.api.ecommerce?.listLayouts?.(activeCompanyId).catch(() => []),
      window.api.ecommerce?.getSettings?.(activeCompanyId).catch(() => null),
    ]);
    setLayouts(Array.isArray(list) ? list : []);
    setKhqr(settings);
    if (settings && (settings.khqrAccountId || settings.khqrImagePath)) {
      window.api.ecommerce?.khqrPreview?.({
        imagePath: settings.khqrImagePath || '',
        accountId: settings.khqrAccountId || '',
        merchantName: settings.khqrMerchantName || 'KT Ceramic',
        merchantCity: settings.khqrMerchantCity || 'Phnom Penh',
        amount: 0,
        currency: settings.khqrCurrency || 'USD',
      }).then((res) => setKhqrDataUrl(res?.dataUrl || '')).catch(() => setKhqrDataUrl(''));
    } else {
      setKhqrDataUrl('');
    }
  }, [activeCompanyId]);

  const loadPresets = useCallback(async (targetDocType) => {
    if (!activeCompanyId || !window.api.ecommerce?.listLayoutPresets) {
      setPresets([]);
      return;
    }
    const list = await window.api.ecommerce.listLayoutPresets(activeCompanyId, targetDocType).catch(() => []);
    setPresets(Array.isArray(list) ? list : []);
  }, [activeCompanyId]);

  useEffect(() => {
    loadBaseData();
  }, [loadBaseData]);

  useEffect(() => {
    loadPresets(docType);
  }, [loadPresets, docType]);

  // Hydrate draft whenever docType or layouts refresh
  useEffect(() => {
    if (!activeCompanyId) return;
    const found = layouts.find((l) => l.docType === docType)
      || (docType === 'pos' ? layouts.find((l) => l.docType === 'receipt') : null)
      || null;
    const normalized = found
      ? normalizeLayout(found, docType, activeCompany)
      : buildDefaultLayout(docType, 'standard', activeCompany);
    setDraft(normalized);
    setSavedSnapshot(serializeLayout(normalized));
    setSelectedBlockId(null);
    setPast([]);
    setFuture([]);
  }, [activeCompanyId, docType, layouts, activeCompany]);

  // Close presets popover on outside click
  useEffect(() => {
    if (!presetsOpen) return undefined;
    function onDown(e) {
      if (presetsRef.current && !presetsRef.current.contains(e.target)) {
        setPresetsOpen(false);
      }
    }
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [presetsOpen]);

  const commitDraft = useCallback((updater) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const next = typeof updater === 'function' ? updater(prev) : updater;
      if (!next || next === prev) return prev;
      setPast((p) => [...p.slice(-(MAX_HISTORY - 1)), prev]);
      setFuture([]);
      return next;
    });
  }, []);

  const handleUndo = useCallback(() => {
    setPast((p) => {
      if (p.length === 0) return p;
      const previous = p[p.length - 1];
      setDraft((curr) => {
        if (curr) setFuture((f) => [curr, ...f.slice(0, MAX_HISTORY - 1)]);
        return previous;
      });
      return p.slice(0, -1);
    });
  }, []);

  const handleRedo = useCallback(() => {
    setFuture((f) => {
      if (f.length === 0) return f;
      const next = f[0];
      setDraft((curr) => {
        if (curr) setPast((p) => [...p.slice(-(MAX_HISTORY - 1)), curr]);
        return next;
      });
      return f.slice(1);
    });
  }, []);

  // Keyboard shortcuts: Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z, Ctrl+Y, Esc
  useEffect(() => {
    function onKeyDown(e) {
      if (e.key === 'Escape') {
        if (presetsOpen) {
          setPresetsOpen(false);
          return;
        }
        if (!savePresetOpen && !testPrintOpen && selectedBlockId) {
          setSelectedBlockId(null);
        }
        return;
      }

      if (isEditableElement(document.activeElement)) return;
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;

      const key = e.key.toLowerCase();
      if (key === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if ((key === 'z' && e.shiftKey) || key === 'y') {
        e.preventDefault();
        handleRedo();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleUndo, handleRedo, presetsOpen, savePresetOpen, testPrintOpen, selectedBlockId]);

  const isDirty = useMemo(
    () => Boolean(draft) && serializeLayout(draft) !== savedSnapshot,
    [draft, savedSnapshot]
  );

  const sampleDoc = useMemo(
    () => SAMPLE_DOCS[docType] || SAMPLE_DOCS.invoice,
    [docType]
  );

  const docCss = useMemo(
    () => (draft ? getDocumentStyles(draft) : ''),
    [draft]
  );

  const selectedBlock = useMemo(
    () => (draft?.blocks || []).find((b) => b.id === selectedBlockId) || null,
    [draft, selectedBlockId]
  );

  /* ── Block Actions ──────────────────────────────────────────────── */

  function handleAddBlock(blockType) {
    if (!draft) return;
    const newBlock = createBlock(blockType, docType);
    commitDraft((prev) => {
      const blocks = [...(prev.blocks || [])];
      const selIdx = selectedBlockId ? blocks.findIndex((b) => b.id === selectedBlockId) : -1;
      if (selIdx >= 0) blocks.splice(selIdx + 1, 0, newBlock);
      else blocks.push(newBlock);
      return { ...prev, blocks };
    });
    setSelectedBlockId(newBlock.id);
  }

  function handleMoveBlock(blockId, direction) {
    commitDraft((prev) => {
      const blocks = [...(prev.blocks || [])];
      const idx = blocks.findIndex((b) => b.id === blockId);
      const targetIdx = idx + direction;
      if (idx < 0 || targetIdx < 0 || targetIdx >= blocks.length) return prev;
      const [moved] = blocks.splice(idx, 1);
      blocks.splice(targetIdx, 0, moved);
      return { ...prev, blocks };
    });
  }

  function handleRemoveBlock(blockId) {
    commitDraft((prev) => ({
      ...prev,
      blocks: (prev.blocks || []).filter((b) => b.id !== blockId),
    }));
    if (selectedBlockId === blockId) setSelectedBlockId(null);
  }

  function handlePatchBlock(blockId, patch) {
    commitDraft((prev) => ({
      ...prev,
      blocks: (prev.blocks || []).map((b) => (b.id === blockId ? { ...b, ...patch } : b)),
    }));
  }

  function handlePatchDocument(patch) {
    commitDraft((prev) => ({ ...prev, ...patch }));
  }

  /* ── Presets & Persistence Actions ──────────────────────────────── */

  function handleApplyBuiltinPreset(presetKey) {
    const fresh = buildDefaultLayout(docType, presetKey, activeCompany);
    // Preserve current company details if user customized them
    const merged = draft
      ? {
          ...fresh,
          headerTitle: draft.headerTitle || fresh.headerTitle,
          headerSubtitle: draft.headerSubtitle || fresh.headerSubtitle,
          phone: draft.phone || fresh.phone,
          vatTin: draft.vatTin || fresh.vatTin,
          address: draft.address || fresh.address,
          bankInfo: draft.bankInfo || fresh.bankInfo,
        }
      : fresh;
    commitDraft(merged);
    setSelectedBlockId(null);
    setPresetsOpen(false);
    const meta = BUILTIN_PRESETS.find((p) => p.id === presetKey);
    addToast(`Applied "${meta?.name || presetKey}" template`, 'info');
  }

  function handleApplyCustomPreset(preset) {
    if (!preset?.config) return;
    const normalized = normalizeLayout({ ...preset.config, docType }, docType, activeCompany);
    commitDraft(normalized);
    setSelectedBlockId(null);
    setPresetsOpen(false);
    addToast(`Loaded preset "${preset.name}"`, 'info');
  }

  function handleResetDefault() {
    const fresh = buildDefaultLayout(docType, 'standard', activeCompany);
    commitDraft(fresh);
    setSelectedBlockId(null);
    addToast('Reset to Standard Clean default', 'info');
  }

  async function handleSaveLayout() {
    if (!draft || !activeCompanyId) return;
    setSaving(true);
    try {
      await window.api.ecommerce.saveLayout(activeCompanyId, docType, draft);
      setSavedSnapshot(serializeLayout(draft));
      addToast(`Saved ${DOCUMENT_TYPE_MAP[docType]?.label || docType} layout`, 'success');
      await loadBaseData();
    } catch (err) {
      addToast(err.message || 'Failed to save layout', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleSavePreset() {
    if (!draft || !activeCompanyId) return;
    const trimmed = presetName.trim();
    if (!trimmed) {
      addToast('Please enter a preset name', 'error');
      return;
    }
    try {
      await window.api.ecommerce.saveLayoutPreset({
        companyId: activeCompanyId,
        docType,
        name: trimmed,
        paperSize: draft.paperSize,
        isDefault: presetIsDefault,
        config: draft,
      });
      setSavePresetOpen(false);
      setPresetName('');
      addToast(`Saved preset "${trimmed}"`, 'success');
      await loadPresets(docType);
      if (presetIsDefault) {
        setSavedSnapshot(serializeLayout(draft));
        await loadBaseData();
      }
    } catch (err) {
      addToast(err.message || 'Failed to save preset', 'error');
    }
  }

  async function handleSetDefaultPreset(preset, e) {
    e.stopPropagation();
    try {
      await window.api.ecommerce.setDefaultLayoutPreset(preset.id);
      addToast(`"${preset.name}" is now the default for ${DOCUMENT_TYPE_MAP[docType]?.label || docType}`, 'success');
      await Promise.all([loadPresets(docType), loadBaseData()]);
    } catch (err) {
      addToast(err.message || 'Failed to set default preset', 'error');
    }
  }

  async function handleDeletePreset(preset, e) {
    e.stopPropagation();
    try {
      await window.api.ecommerce.deleteLayoutPreset(preset.id);
      addToast(`Deleted preset "${preset.name}"`, 'info');
      await loadPresets(docType);
    } catch (err) {
      addToast(err.message || 'Failed to delete preset', 'error');
    }
  }

  if (!activeCompanyId) {
    return (
      <div className="page">
        <PageHeader title="Document Layout Designer" />
        <NoCompanyState purpose="customize document layouts" />
      </div>
    );
  }

  const currentPaper = draft?.paperSize || 'A4';
  const paperInfo = PAPER_SIZES[currentPaper] || PAPER_SIZES.A4;
  const currentDocMeta = DOCUMENT_TYPE_MAP[docType] || DOCUMENT_TYPES[0];

  return (
    <div className="page" style={{ paddingBottom: 8 }}>
      <div className="doc-designer">
        {/* ── Top Studio Toolbar ──────────────────────────────────── */}
        <header className="doc-designer__toolbar">
          <div className="doc-toolbar__group">
            <Select
              className="doc-toolbar__doctype"
              value={docType}
              onChange={(e) => setDocType(e.target.value)}
              aria-label="Document type"
            >
              {DOCUMENT_TYPES.map((dt) => (
                <option key={dt.id} value={dt.id}>
                  {dt.label}
                </option>
              ))}
            </Select>
          </div>

          <div className="doc-toolbar__divider" />

          {/* Paper Size Pills */}
          <div className="doc-pill-group" role="group" aria-label="Paper size">
            {PAPER_SIZE_KEYS.map((size) => (
              <button
                key={size}
                type="button"
                className={`doc-pill ${currentPaper === size ? 'doc-pill--active' : ''}`}
                onClick={() => handlePatchDocument({ paperSize: size })}
              >
                {size}
              </button>
            ))}
          </div>

          <div className="doc-toolbar__divider" />

          {/* Templates & Custom Presets Dropdown */}
          <div className="doc-presets-anchor" ref={presetsRef}>
            <button
              type="button"
              className="doc-presets-trigger"
              onClick={() => setPresetsOpen((o) => !o)}
              aria-expanded={presetsOpen}
            >
              <span>Templates &amp; Presets</span>
              {presets.length > 0 ? <Badge tone="blue">{presets.length}</Badge> : null}
              <span aria-hidden="true">▾</span>
            </button>

            {presetsOpen ? (
              <div className="doc-presets-popover" role="menu">
                <div className="doc-presets-heading">Built-in Defaults (1-Click Apply)</div>
                {BUILTIN_PRESETS.map((p) => (
                  <div
                    key={p.id}
                    className={`doc-preset-item ${draft?.presetKey === p.id ? 'doc-preset-item--active' : ''}`}
                    onClick={() => handleApplyBuiltinPreset(p.id)}
                    role="menuitem"
                    tabIndex={0}
                    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') handleApplyBuiltinPreset(p.id); }}
                  >
                    <div className="doc-preset-item__main">
                      <div className="doc-preset-item__name">
                        <span>{p.name}</span>
                        {draft?.presetKey === p.id ? <Badge tone="emerald">Active</Badge> : null}
                      </div>
                      <div className="doc-preset-item__desc">{p.description}</div>
                    </div>
                  </div>
                ))}

                <div className="doc-presets-heading" style={{ marginTop: 6 }}>
                  Saved Presets — {currentDocMeta.shortLabel}
                </div>
                {presets.length === 0 ? (
                  <div style={{ padding: '6px 8px', fontSize: 11.5, color: 'var(--c-text-muted)' }}>
                    No custom presets saved for {currentDocMeta.label} yet.
                  </div>
                ) : (
                  presets.map((p) => (
                    <div
                      key={p.id}
                      className="doc-preset-item"
                      onClick={() => handleApplyCustomPreset(p)}
                      role="menuitem"
                      tabIndex={0}
                      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') handleApplyCustomPreset(p); }}
                    >
                      <div className="doc-preset-item__main">
                        <div className="doc-preset-item__name">
                          <span>{p.name}</span>
                          {p.isDefault ? <Badge tone="blue">Default</Badge> : null}
                        </div>
                        <div className="doc-preset-item__desc">{p.paperSize || 'A4'}</div>
                      </div>
                      <div className="doc-preset-item__actions">
                        {!p.isDefault ? (
                          <button
                            type="button"
                            className="doc-icon-btn"
                            title="Set as default for this document type"
                            onClick={(e) => handleSetDefaultPreset(p, e)}
                          >
                            ★
                          </button>
                        ) : null}
                        <button
                          type="button"
                          className="doc-icon-btn doc-icon-btn--danger"
                          title="Delete preset"
                          onClick={(e) => handleDeletePreset(p, e)}
                        >
                          ×
                        </button>
                      </div>
                    </div>
                  ))
                )}

                <div className="doc-presets-footer">
                  <Button
                    size="sm"
                    style={{ width: '100%' }}
                    onClick={() => {
                      setPresetsOpen(false);
                      setPresetName(`${currentDocMeta.shortLabel} Custom`);
                      setPresetIsDefault(true);
                      setSavePresetOpen(true);
                    }}
                  >
                    + Save Current as Preset…
                  </Button>
                </div>
              </div>
            ) : null}
          </div>

          <div className="doc-toolbar__spacer" />

          {/* History, Reset, Preview, Save */}
          <div className="doc-toolbar__group">
            <button
              type="button"
              className="doc-icon-btn"
              onClick={handleUndo}
              disabled={past.length === 0}
              title="Undo (Ctrl/Cmd+Z)"
              aria-label="Undo"
            >
              ↶
            </button>
            <button
              type="button"
              className="doc-icon-btn"
              onClick={handleRedo}
              disabled={future.length === 0}
              title="Redo (Ctrl/Cmd+Shift+Z)"
              aria-label="Redo"
            >
              ↷
            </button>
            <Button size="sm" variant="ghost" onClick={handleResetDefault} disabled={!draft}>
              Reset
            </Button>
            <Button size="sm" onClick={() => setTestPrintOpen(true)} disabled={!draft}>
              Test Print Preview
            </Button>
            <Button size="sm" variant="primary" onClick={handleSaveLayout} disabled={!draft || saving}>
              {isDirty ? <span className="doc-unsaved-dot" title="Unsaved changes" /> : null}
              {saving ? 'Saving…' : 'Save Layout'}
            </Button>
          </div>
        </header>

        {/* ── 3-Column Visual Studio Workspace ────────────────────── */}
        <div className="doc-designer__workspace">
          {/* 1. Left Column: Blocks Palette */}
          <aside className="doc-palette" aria-label="Document blocks palette">
            <div className="doc-panel-header">
              <span className="doc-panel-title">Blocks</span>
              <span style={{ fontSize: 11, color: 'var(--c-text-subtle)' }}>Click to add</span>
            </div>
            <div className="doc-palette__list">
              {BLOCK_CATALOG.map((item) => (
                <button
                  key={item.type}
                  type="button"
                  className="doc-palette__item"
                  onClick={() => handleAddBlock(item.type)}
                  title={item.description}
                >
                  <span className="doc-palette__icon" aria-hidden="true">{item.icon}</span>
                  <span className="doc-palette__meta">
                    <div className="doc-palette__label">{item.label}</div>
                    <div className="doc-palette__desc">{item.description}</div>
                  </span>
                  <span className="doc-palette__plus" aria-hidden="true">+</span>
                </button>
              ))}
            </div>
          </aside>

          {/* 2. Center Column: Live Interactive Paper Preview */}
          <main
            className="doc-canvas"
            onClick={() => setSelectedBlockId(null)}
            aria-label="Live document canvas"
          >
            <div className="doc-canvas__meta">
              <span>{currentDocMeta.label}</span>
              <span>·</span>
              <span>{currentDocMeta.khmerLabel}</span>
              <span>·</span>
              <span>{paperInfo.label} ({paperInfo.description})</span>
            </div>

            {draft ? (
              <div
                className={`doc-paper doc-paper--${currentPaper}`}
                onClick={(e) => {
                  if (e.target === e.currentTarget) setSelectedBlockId(null);
                }}
              >
                <style>{docCss}</style>
                <div className="doc-sheet">
                  {(draft.blocks || []).length === 0 ? (
                    <div className="doc-paper__empty">
                      No blocks yet. Click any block on the left to add it to this document.
                    </div>
                  ) : (
                    draft.blocks.map((block, index) => {
                      const isSelected = block.id === selectedBlockId;
                      const html = renderBlockHtml(block, draft, sampleDoc, { khqr, khqrDataUrl });
                      const meta = BLOCK_CATALOG_MAP[block.type];
                      return (
                        <div
                          key={block.id}
                          className={`doc-block-wrap ${isSelected ? 'doc-block-wrap--selected' : ''}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedBlockId(block.id);
                          }}
                        >
                          {isSelected ? (
                            <div
                              className="doc-block-toolbar"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <span className="doc-block-toolbar__tag">{meta?.label || block.type}</span>
                              <button
                                type="button"
                                className="doc-block-toolbar__btn"
                                disabled={index === 0}
                                title="Move Up"
                                aria-label="Move block up"
                                onClick={() => handleMoveBlock(block.id, -1)}
                              >
                                ↑
                              </button>
                              <button
                                type="button"
                                className="doc-block-toolbar__btn"
                                disabled={index === draft.blocks.length - 1}
                                title="Move Down"
                                aria-label="Move block down"
                                onClick={() => handleMoveBlock(block.id, 1)}
                              >
                                ↓
                              </button>
                              <button
                                type="button"
                                className="doc-block-toolbar__btn doc-block-toolbar__btn--remove"
                                title="Remove Block"
                                aria-label="Remove block"
                                onClick={() => handleRemoveBlock(block.id)}
                              >
                                ×
                              </button>
                            </div>
                          ) : null}

                          <div
                            className="doc-block"
                            dangerouslySetInnerHTML={{
                              __html: html || `<div style="padding:8px;font-size:11px;color:#9ca3af;border:1px dashed #d1d5db;border-radius:4px;">${meta?.label || block.type} (empty — click to edit)</div>`,
                            }}
                          />
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            ) : null}
          </main>

          {/* 3. Right Column: Contextual Inspector */}
          <aside className="doc-inspector" aria-label="Properties inspector">
            <div className="doc-panel-header">
              <span className="doc-panel-title">
                {selectedBlock ? (BLOCK_CATALOG_MAP[selectedBlock.type]?.label || selectedBlock.type) : 'Document'}
              </span>
              {selectedBlock ? (
                <button
                  type="button"
                  className="doc-icon-btn"
                  style={{ fontSize: 11, fontWeight: 600 }}
                  onClick={() => setSelectedBlockId(null)}
                >
                  ← Document
                </button>
              ) : null}
            </div>

            <div className="doc-inspector__body">
              {!draft ? null : selectedBlock ? (
                <BlockInspector
                  block={selectedBlock}
                  onPatchBlock={(patch) => handlePatchBlock(selectedBlock.id, patch)}
                />
              ) : (
                <>
                  <div className="doc-insp-section">
                    <div className="doc-insp-section__title">Brand &amp; Typography</div>
                    <div className="doc-insp-field">
                      <span className="doc-insp-label">Accent Color</span>
                      <div className="doc-swatches">
                        {ACCENT_SWATCHES.map((hex) => (
                          <button
                            key={hex}
                            type="button"
                            className={`doc-swatch ${draft.accentColor === hex ? 'doc-swatch--active' : ''}`}
                            style={{ backgroundColor: hex }}
                            onClick={() => handlePatchDocument({ accentColor: hex })}
                            aria-label={`Set accent color ${hex}`}
                          />
                        ))}
                        <input
                          type="color"
                          className="doc-color-input"
                          value={draft.accentColor || '#111827'}
                          onChange={(e) => handlePatchDocument({ accentColor: e.target.value })}
                          aria-label="Custom accent color"
                        />
                      </div>
                    </div>

                    <div className="doc-insp-field">
                      <span className="doc-insp-label">Base Font Size</span>
                      <div className="doc-range-row">
                        <input
                          type="range"
                          min="10"
                          max="16"
                          step="1"
                          value={draft.fontSize ?? 12}
                          onChange={(e) => handlePatchDocument({ fontSize: Number(e.target.value) })}
                          aria-label="Base font size"
                        />
                        <span className="doc-range-val">{draft.fontSize ?? 12}px</span>
                      </div>
                    </div>

                    <div className="doc-insp-field">
                      <span className="doc-insp-label">Page Margin</span>
                      <div className="doc-pill-group" role="group" aria-label="Page margin" style={{ width: '100%' }}>
                        {Object.values(PAGE_MARGINS).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            className={`doc-pill ${(draft.pageMargin || 'normal') === opt.id ? 'doc-pill--active' : ''}`}
                            style={{ flex: 1 }}
                            onClick={() => handlePatchDocument({ pageMargin: opt.id })}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="doc-insp-section">
                    <div className="doc-insp-section__title">Company Header Info</div>
                    <label className="doc-insp-field">
                      <span className="doc-insp-label">Company Header Title</span>
                      <Input
                        value={draft.headerTitle || ''}
                        onChange={(e) => handlePatchDocument({ headerTitle: e.target.value })}
                        placeholder="KT Ceramic Co., Ltd"
                      />
                    </label>
                    <label className="doc-insp-field">
                      <span className="doc-insp-label">Subtitle / Tagline</span>
                      <Input
                        value={draft.headerSubtitle || ''}
                        onChange={(e) => handlePatchDocument({ headerSubtitle: e.target.value })}
                        placeholder="Tiles, Sanitary Ware & Building Materials"
                      />
                    </label>
                    <label className="doc-insp-field">
                      <span className="doc-insp-label">Phone</span>
                      <Input
                        value={draft.phone || ''}
                        onChange={(e) => handlePatchDocument({ phone: e.target.value })}
                        placeholder="012 345 678"
                      />
                    </label>
                    <label className="doc-insp-field">
                      <span className="doc-insp-label">VAT TIN</span>
                      <Input
                        value={draft.vatTin || ''}
                        onChange={(e) => handlePatchDocument({ vatTin: e.target.value })}
                        placeholder="K001-902104567"
                      />
                    </label>
                    <label className="doc-insp-field">
                      <span className="doc-insp-label">Address</span>
                      <Input
                        value={draft.address || ''}
                        onChange={(e) => handlePatchDocument({ address: e.target.value })}
                        placeholder="Phnom Penh, Cambodia"
                      />
                    </label>
                    <label className="doc-insp-field">
                      <span className="doc-insp-label">Bank / Payment Info</span>
                      <Input
                        value={draft.bankInfo || ''}
                        onChange={(e) => handlePatchDocument({ bankInfo: e.target.value })}
                        placeholder="ABA Bank: 000 123 456 (KT Ceramic)"
                      />
                    </label>
                  </div>

                  <div className="doc-shortcuts-card">
                    <div style={{ fontWeight: 700, color: 'var(--c-text)', marginBottom: 2 }}>Quick Tips</div>
                    <div className="doc-shortcuts-card__row">
                      <span>Click any block on paper to edit</span>
                    </div>
                    <div className="doc-shortcuts-card__row">
                      <span>Undo / Redo</span>
                      <span>
                        <kbd className="doc-kbd">Ctrl/Cmd+Z</kbd> / <kbd className="doc-kbd">Shift+Z</kbd>
                      </span>
                    </div>
                    <div className="doc-shortcuts-card__row">
                      <span>Deselect block</span>
                      <kbd className="doc-kbd">Esc</kbd>
                    </div>
                  </div>
                </>
              )}
            </div>
          </aside>
        </div>
      </div>

      {/* ── Save as Custom Preset Modal ──────────────────────────── */}
      <Modal
        open={savePresetOpen}
        onClose={() => setSavePresetOpen(false)}
        title={`Save Preset — ${currentDocMeta.label}`}
        size="sm"
        confirmOnDirty={false}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <label className="field">
            <span className="field__label">Preset Name</span>
            <Input
              value={presetName}
              onChange={(e) => setPresetName(e.target.value)}
              placeholder="e.g. Showroom A4 Tax Invoice"
              autoFocus
              onKeyDown={(e) => { if (e.key === 'Enter') handleSavePreset(); }}
            />
          </label>
          <label className="doc-check-row">
            <input
              type="checkbox"
              checked={presetIsDefault}
              onChange={(e) => setPresetIsDefault(e.target.checked)}
            />
            Set as default for {currentDocMeta.label}
          </label>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
            <Button onClick={() => setSavePresetOpen(false)}>Cancel</Button>
            <Button variant="primary" onClick={handleSavePreset}>Save Preset</Button>
          </div>
        </div>
      </Modal>

      {/* ── Live Test Print Preview Modal ────────────────────────── */}
      <DesignerPrintPreviewModal
        open={testPrintOpen}
        onClose={() => setTestPrintOpen(false)}
        layout={draft}
        sampleDoc={sampleDoc}
        khqr={khqr}
        khqrDataUrl={khqrDataUrl}
      />
    </div>
  );
}
