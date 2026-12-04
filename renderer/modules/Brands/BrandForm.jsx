import { useEffect, useState } from 'react';
import { Button, Field, Input, Modal, Select, Textarea } from '../../components/ui.jsx';
import { useAppStore } from '../../store/index.js';
import { appImageSrc } from '../../lib/imageUrl.js';

const COLOR_PRESETS = ['#2563eb', '#047857', '#b45309', '#b91c1c', '#7c3aed', '#0891b2', '#1c1c1f'];

function emptyLabelMeta() {
  return {
    accentPosition: 'none',
    tagline: '',
    website: '',
    distributor: '',
    address: '',
    email: '',
    phone: '',
    footerNote: '',
    certBadge: '',
  };
}

function emptyForm() {
  return { name: '', color: COLOR_PRESETS[0], icon: null, labelMeta: emptyLabelMeta() };
}

function brandToForm(b) {
  const m = b?.labelMeta && typeof b.labelMeta === 'object' ? b.labelMeta : {};
  return {
    name: b.name ?? '',
    color: b.color ?? COLOR_PRESETS[0],
    icon: b.icon ?? null,
    labelMeta: {
      accentPosition: m.accentPosition || 'none',
      tagline: m.tagline ?? '',
      website: m.website ?? '',
      distributor: m.distributor ?? '',
      address: m.address ?? '',
      email: m.email ?? '',
      phone: m.phone ?? '',
      footerNote: m.footerNote ?? '',
      certBadge: m.certBadge ?? '',
    },
  };
}

export function BrandForm({ open, brand, onClose, onSubmit, onDelete }) {
  const addToast = useAppStore((s) => s.addToast);
  const [form, setForm] = useState(emptyForm());
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  // Cache stamp for the icon preview. A new upload is written over the same
  // `<brand>.png` path, so without a fresh stamp the browser keeps showing
  // the old picture (AGENTS.md §12).
  const [iconStamp, setIconStamp] = useState(null);
  const isEdit = !!brand;

  useEffect(() => {
    if (!open) return;
    setForm(brand ? brandToForm(brand) : emptyForm());
    setIconStamp(brand?.updatedAt ?? null);
    setError(null);
  }, [open, brand]);

  const setMeta = (key, value) => setForm((f) => ({ ...f, labelMeta: { ...f.labelMeta, [key]: value } }));

  async function handlePickIcon() {
    try {
      const filePath = await window.api.files.pickImageFile();
      if (!filePath) return;
      const { relativePath } = await window.api.brands.uploadIcon(filePath, form.name || 'brand');
      setForm((f) => ({ ...f, icon: relativePath }));
      setIconStamp(`u${Date.now()}`);
    } catch (err) {
      addToast(err.message, 'error');
    }
  }

  async function handlePickCertBadge() {
    try {
      const filePath = await window.api.files.pickImageFile();
      if (!filePath) return;
      const { relativePath } = await window.api.labels.importAsset(filePath, `${form.name || 'brand'}-cert`);
      setMeta('certBadge', relativePath);
    } catch (err) {
      addToast(err.message, 'error');
    }
  }

  async function handleSave() {
    if (!form.name.trim()) {
      setError('Brand name is required');
      return;
    }
    setSaving(true);
    try {
      await onSubmit({ name: form.name.trim(), color: form.color, icon: form.icon, labelMeta: form.labelMeta });
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  const iconSrc = appImageSrc(form.icon, iconStamp);
  const certSrc = form.labelMeta.certBadge ? appImageSrc(form.labelMeta.certBadge, brand?.updatedAt) : '';

  const footer = (
    <>
      {isEdit ? <Button variant="danger" onClick={onDelete}>Delete</Button> : null}
      <div style={{ flex: 1 }} />
      <Button onClick={onClose}>Cancel</Button>
      <Button variant="primary" disabled={saving || !form.name.trim()} onClick={handleSave}>
        {saving ? 'Saving…' : isEdit ? 'Save' : 'Create'}
      </Button>
    </>
  );

  return (
    <Modal open={open} onClose={onClose} size="lg" title={isEdit ? `Edit ${brand?.name}` : 'New brand'} footer={footer}>
      <div className="form-grid">
        <Field label="Name" required error={error} span="full">
          {({ id }) => (
            <Input
              id={id}
              autoFocus
              value={form.name}
              invalid={!!error}
              onChange={(e) => { setForm((f) => ({ ...f, name: e.target.value })); if (error) setError(null); }}
              placeholder="e.g. ROYAL"
            />
          )}
        </Field>

        <Field label="Color" hint="Also powers brand accent bars on packaging stickers." span="full">
          {() => (
            <div className="color-presets">
              {COLOR_PRESETS.map((c) => (
                <button
                  key={c}
                  type="button"
                  className={`color-preset${form.color === c ? ' is-active' : ''}`}
                  style={{ background: c }}
                  onClick={() => setForm((f) => ({ ...f, color: c }))}
                  aria-label={`Color ${c}`}
                />
              ))}
              <label className="color-preset color-preset--custom" title="Custom">
                <input
                  type="color"
                  value={form.color}
                  onChange={(e) => setForm((f) => ({ ...f, color: e.target.value }))}
                />
              </label>
            </div>
          )}
        </Field>

        <Field label="Brand logo / icon" hint="Shown on product cards and brand-aware labels." span="full">
          {() => (
            <div className="brand-icon-row">
              <div
                className={`brand-icon-preview${iconSrc ? ' has-icon' : ''}`}
                style={iconSrc ? undefined : { background: form.color }}
              >
                {iconSrc ? <img src={iconSrc} alt="" /> : <span>{form.name.slice(0, 2).toUpperCase() || 'BR'}</span>}
              </div>
              <div className="brand-icon-actions">
                <Button onClick={handlePickIcon}>{form.icon ? 'Replace logo…' : 'Upload logo…'}</Button>
                {form.icon ? (
                  <Button variant="ghost" onClick={() => setForm((f) => ({ ...f, icon: null }))}>Remove</Button>
                ) : null}
              </div>
            </div>
          )}
        </Field>

        <div className="brand-label-meta">
          <div className="brand-label-meta__head">
            <h3 className="section-title">Label &amp; packaging profile</h3>
            <p className="muted">Shared templates read these fields automatically for any product of this brand.</p>
          </div>
          <div className="brand-label-meta__grid">
            <Field label="Sticker accent strip">
              {({ id }) => (
                <Select id={id} value={form.labelMeta.accentPosition} onChange={(e) => setMeta('accentPosition', e.target.value)}>
                  <option value="none">None (white edge)</option>
                  <option value="top">Top strip (brand color)</option>
                  <option value="bottom">Bottom strip (brand color)</option>
                </Select>
              )}
            </Field>
            <Field label="Tagline / Founded">
              {({ id }) => (
                <Input id={id} value={form.labelMeta.tagline} onChange={(e) => setMeta('tagline', e.target.value)} placeholder="e.g. E.S.T 2001" />
              )}
            </Field>
            <Field label="Website (QR &amp; caption)">
              {({ id }) => (
                <Input id={id} value={form.labelMeta.website} onChange={(e) => setMeta('website', e.target.value)} placeholder="e.g. www.royalsanitaryware.com" />
              )}
            </Field>
            <Field label="Distributor / Customer care title">
              {({ id }) => (
                <Input id={id} value={form.labelMeta.distributor} onChange={(e) => setMeta('distributor', e.target.value)} placeholder="e.g. Distributor: ROYAL SANITARY GROUP CO.,LTD" />
              )}
            </Field>
            <Field label="Address" span="full">
              {({ id }) => (
                <Textarea id={id} rows={2} value={form.labelMeta.address} onChange={(e) => setMeta('address', e.target.value)} placeholder="e.g. No. 14, Street 336, Khan Toul Kork, Phnom Penh, Cambodia" />
              )}
            </Field>
            <Field label="Email">
              {({ id }) => (
                <Input id={id} value={form.labelMeta.email} onChange={(e) => setMeta('email', e.target.value)} placeholder="e.g. support@kasabathware.com" />
              )}
            </Field>
            <Field label="Phone / Call center">
              {({ id }) => (
                <Input id={id} value={form.labelMeta.phone} onChange={(e) => setMeta('phone', e.target.value)} placeholder="e.g. 023-880-000" />
              )}
            </Field>
            <Field label="Footer note" span="full">
              {({ id }) => (
                <Input id={id} value={form.labelMeta.footerNote} onChange={(e) => setMeta('footerNote', e.target.value)} placeholder="e.g. For more information, please contact Call Center." />
              )}
            </Field>
            <Field label="Certification badge (optional)" hint="Automatic fallback for Cert badge elements." span="full">
              {() => (
                <div className="brand-icon-row">
                  <div className={`brand-icon-preview${certSrc ? ' has-icon' : ''}`}>
                    {certSrc ? <img src={certSrc} alt="" /> : <span>TIS</span>}
                  </div>
                  <div className="brand-icon-actions">
                    <Button size="sm" onClick={handlePickCertBadge}>{form.labelMeta.certBadge ? 'Replace badge…' : 'Upload badge…'}</Button>
                    {form.labelMeta.certBadge ? (
                      <Button size="sm" variant="ghost" onClick={() => setMeta('certBadge', '')}>Remove</Button>
                    ) : null}
                  </div>
                </div>
              )}
            </Field>
          </div>
        </div>
      </div>
    </Modal>
  );
}
