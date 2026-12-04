import { useCallback, useEffect, useState } from 'react';
import { useAppStore } from '../../store/index.js';
import { PageHeader } from '../../components/PageHeader.jsx';
import { Badge, Button, EmptyState, Input, Modal, Select } from '../../components/ui.jsx';
import { CustomerPicker } from '../../components/EntityPickers.jsx';
import { formatDate } from '../../lib/format.js';
import { NoCompanyState } from '../Companies/NoCompanyState.jsx';
import { DocumentDesignerPage } from './DocumentDesignerPage.jsx';

function fmtUsd(n) {
  const v = Number(n) || 0;
  return `$ ${v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/* ─── 1. Storefront & Online Orders Hub ───────────────────────────── */

const ORDER_STATUS_TONES = {
  new: 'blue',
  confirmed: 'emerald',
  packing: 'amber',
  shipped: 'blue',
  completed: 'emerald',
  cancelled: 'slate',
};

export function EcommerceHub() {
  const activeCompanyId = useAppStore((s) => s.activeCompanyId);
  const addToast = useAppStore((s) => s.addToast);

  const [settings, setSettings] = useState(null);
  const [orders, setOrders] = useState([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [orderForm, setOrderForm] = useState({
    channel: 'storefront',
    customerName: '',
    customerPhone: '',
    deliveryAddress: '',
    paymentStatus: 'unpaid',
    totalUsd: '',
    notes: '',
  });

  const load = useCallback(async () => {
    if (!activeCompanyId) return;
    const [s, o] = await Promise.all([
      window.api.ecommerce.getSettings(activeCompanyId).catch(() => null),
      window.api.ecommerce.listOrders(activeCompanyId, {}).catch(() => []),
    ]);
    setSettings(s);
    setOrders(Array.isArray(o) ? o : []);
  }, [activeCompanyId]);

  useEffect(() => { load(); }, [load]);

  async function saveStorefront() {
    if (!settings) return;
    await window.api.ecommerce.saveSettings(activeCompanyId, settings);
    addToast('Storefront settings saved', 'success');
    load();
  }

  async function handleCreateOrder() {
    if (!orderForm.customerName.trim()) { addToast('Customer name is required', 'error'); return; }
    try {
      await window.api.ecommerce.createOrder(activeCompanyId, {
        ...orderForm,
        totalUsd: Number(orderForm.totalUsd) || 0,
      });
      setModalOpen(false);
      setOrderForm({ channel: 'storefront', customerName: '', customerPhone: '', deliveryAddress: '', paymentStatus: 'unpaid', totalUsd: '', notes: '' });
      addToast('Online order logged', 'success');
      load();
    } catch (err) {
      addToast(err.message, 'error');
    }
  }

  async function handleConvert(order) {
    try {
      const res = await window.api.ecommerce.convertOrderToInvoice(order.id);
      if (res?.alreadyConverted) addToast('Already converted to invoice', 'info');
      else addToast(`Converted ${order.orderNumber} to Invoice ${res.invoice?.docNumber || ''}`, 'success');
      load();
    } catch (err) {
      addToast(err.message, 'error');
    }
  }

  async function handleStatusChange(order, status) {
    await window.api.ecommerce.updateOrderStatus(order.id, { status });
    load();
  }

  if (!activeCompanyId) return <div className="page"><PageHeader title="Storefront & Online Orders" /><NoCompanyState purpose="manage e-commerce" /></div>;

  const newCount = orders.filter((o) => o.status === 'new').length;
  const paidCount = orders.filter((o) => o.paymentStatus === 'paid').length;
  const totalRev = orders.reduce((s, o) => s + (o.status === 'cancelled' ? 0 : o.totalUsd), 0);

  return (
    <div className="page page--dashboard">
      <PageHeader
        title="Storefront & Online Orders"
        subtitle="Manage online catalog visibility, Telegram/Facebook/Web orders, and one-click conversion to Sales Invoices."
        actions={<Button variant="primary" onClick={() => setModalOpen(true)}>+ Log Online Order</Button>}
      />

      <div className="stat-grid">
        <div className="stat-card">
          <div className="stat-card__label">Storefront</div>
          <div className="stat-card__value">{settings?.storefrontEnabled ? 'Live' : 'Draft'}</div>
          <div className="stat-card__hint">{settings?.storeSlug ? `/${settings.storeSlug}` : 'Not published'}</div>
        </div>
        <div className="stat-card"><div className="stat-card__label">New Orders</div><div className="stat-card__value">{newCount}</div></div>
        <div className="stat-card"><div className="stat-card__label">Paid Orders</div><div className="stat-card__value">{paidCount}</div></div>
        <div className="stat-card"><div className="stat-card__label">Online Revenue</div><div className="stat-card__value">{fmtUsd(totalRev)}</div></div>
      </div>

      {settings ? (
        <section className="dash-panel">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <h2 className="section-title" style={{ margin: 0 }}>Storefront Configuration</h2>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
              <input type="checkbox" checked={settings.storefrontEnabled} onChange={(e) => setSettings({ ...settings, storefrontEnabled: e.target.checked })} />
              Storefront Enabled
            </label>
          </div>
          <div className="form-grid">
            <label className="field">
              <span className="field__label">Store Display Name</span>
              <Input value={settings.storeName} onChange={(e) => setSettings({ ...settings, storeName: e.target.value })} />
            </label>
            <label className="field">
              <span className="field__label">Store Slug</span>
              <Input value={settings.storeSlug} onChange={(e) => setSettings({ ...settings, storeSlug: e.target.value })} placeholder="kt-ceramic" />
            </label>
            <label className="field">
              <span className="field__label">Order Phone</span>
              <Input value={settings.phone} onChange={(e) => setSettings({ ...settings, phone: e.target.value })} placeholder="012 345 678" />
            </label>
            <label className="field">
              <span className="field__label">Telegram Order Handle</span>
              <Input value={settings.telegramHandle} onChange={(e) => setSettings({ ...settings, telegramHandle: e.target.value })} placeholder="@ktceramic" />
            </label>
          </div>
          <label className="field" style={{ marginTop: 10 }}>
            <span className="field__label">Storefront Banner Copy</span>
            <Input value={settings.bannerText} onChange={(e) => setSettings({ ...settings, bannerText: e.target.value })} />
          </label>
          <div style={{ display: 'flex', gap: 16, alignItems: 'center', marginTop: 12 }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
              <input type="checkbox" checked={settings.showPrices} onChange={(e) => setSettings({ ...settings, showPrices: e.target.checked })} />
              Show retail prices
            </label>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
              <input type="checkbox" checked={settings.showStock} onChange={(e) => setSettings({ ...settings, showStock: e.target.checked })} />
              Show live stock availability
            </label>
            <Button variant="primary" size="sm" onClick={saveStorefront} style={{ marginLeft: 'auto' }}>Save Storefront</Button>
          </div>
        </section>
      ) : null}

      <section className="dash-panel" style={{ padding: 0, overflow: 'hidden' }}>
        <div style={{ padding: '12px 14px', borderBottom: '1px solid var(--c-border)' }}>
          <h2 className="section-title" style={{ margin: 0 }}>Online &amp; Social Orders</h2>
        </div>
        {orders.length === 0 ? (
          <div style={{ padding: 14 }}>
            <EmptyState
              title="No online orders yet"
              body="Log orders from Telegram, Facebook, or your web catalog and convert them to Invoices in one click."
              action={<Button variant="primary" onClick={() => setModalOpen(true)}>+ Log Online Order</Button>}
            />
          </div>
        ) : (
          <table className="lib-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                <th style={{ textAlign: 'left', padding: '10px 14px' }}>Order #</th>
                <th style={{ textAlign: 'left', padding: '10px 14px' }}>Channel</th>
                <th style={{ textAlign: 'left', padding: '10px 14px' }}>Customer</th>
                <th style={{ textAlign: 'left', padding: '10px 14px' }}>Date</th>
                <th style={{ textAlign: 'right', padding: '10px 14px' }}>Total</th>
                <th style={{ textAlign: 'left', padding: '10px 14px' }}>Status</th>
                <th style={{ textAlign: 'right', padding: '10px 14px' }}>Invoice</th>
              </tr>
            </thead>
            <tbody>
              {orders.map((o) => (
                <tr key={o.id} style={{ borderTop: '1px solid var(--c-border)' }}>
                  <td style={{ padding: '10px 14px', fontWeight: 600 }}>{o.orderNumber}</td>
                  <td style={{ padding: '10px 14px', textTransform: 'capitalize' }}>{o.channel}</td>
                  <td style={{ padding: '10px 14px' }}>
                    <div style={{ fontWeight: 500 }}>{o.customerName}</div>
                    {o.customerPhone ? <div className="muted" style={{ fontSize: 11 }}>{o.customerPhone}</div> : null}
                  </td>
                  <td style={{ padding: '10px 14px' }}>{formatDate(o.createdAt)}</td>
                  <td style={{ padding: '10px 14px', textAlign: 'right', fontWeight: 600 }}>{fmtUsd(o.totalUsd)}</td>
                  <td style={{ padding: '10px 14px' }}>
                    <Select value={o.status} onChange={(e) => handleStatusChange(o, e.target.value)} style={{ width: 120 }}>
                      <option value="new">New</option>
                      <option value="confirmed">Confirmed</option>
                      <option value="packing">Packing</option>
                      <option value="shipped">Shipped</option>
                      <option value="completed">Completed</option>
                      <option value="cancelled">Cancelled</option>
                    </Select>
                  </td>
                  <td style={{ padding: '10px 14px', textAlign: 'right' }}>
                    {o.salesDocId ? (
                      <Badge tone={ORDER_STATUS_TONES.completed}>Invoiced</Badge>
                    ) : (
                      <Button size="sm" onClick={() => handleConvert(o)}>Convert → Invoice</Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <Modal open={modalOpen} title="Log Online Order" onClose={() => setModalOpen(false)} size="lg">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="form-grid">
            <label className="field">
              <span className="field__label">Channel</span>
              <Select value={orderForm.channel} onChange={(e) => setOrderForm({ ...orderForm, channel: e.target.value })}>
                <option value="storefront">Storefront</option>
                <option value="telegram">Telegram</option>
                <option value="facebook">Facebook</option>
              </Select>
            </label>
            <label className="field">
              <span className="field__label">Payment Status</span>
              <Select value={orderForm.paymentStatus} onChange={(e) => setOrderForm({ ...orderForm, paymentStatus: e.target.value })}>
                <option value="unpaid">Unpaid / COD</option>
                <option value="khqr_pending">Bakong KHQR Pending</option>
                <option value="paid">Paid</option>
              </Select>
            </label>
            <label className="field">
              <span className="field__label">Customer *</span>
              <CustomerPicker
                companyId={activeCompanyId}
                value={orderForm.customerId || ''}
                onSelect={(c) => setOrderForm((f) => ({
                  ...f,
                  customerId: c?.id || '',
                  customerName: c?.name || f.customerName,
                  customerPhone: c?.phone || f.customerPhone,
                  deliveryAddress: c?.address || f.deliveryAddress,
                }))}
                emptyLabel="New / Walk-in buyer"
              />
            </label>
            <label className="field">
              <span className="field__label">Customer Name *</span>
              <Input value={orderForm.customerName} onChange={(e) => setOrderForm({ ...orderForm, customerName: e.target.value })} placeholder="Customer name" />
            </label>
            <label className="field">
              <span className="field__label">Phone</span>
              <Input value={orderForm.customerPhone} onChange={(e) => setOrderForm({ ...orderForm, customerPhone: e.target.value })} placeholder="012 345 678" />
            </label>
            <label className="field">
              <span className="field__label">Order Total (USD)</span>
              <Input type="number" min="0" step="0.01" value={orderForm.totalUsd} onChange={(e) => setOrderForm({ ...orderForm, totalUsd: e.target.value })} />
            </label>
            <label className="field">
              <span className="field__label">Delivery Address</span>
              <Input value={orderForm.deliveryAddress} onChange={(e) => setOrderForm({ ...orderForm, deliveryAddress: e.target.value })} />
            </label>
          </div>
          <label className="field">
            <span className="field__label">Notes / Items</span>
            <Input value={orderForm.notes} onChange={(e) => setOrderForm({ ...orderForm, notes: e.target.value })} placeholder="Tile codes, box qty, delivery time…" />
          </label>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button variant="primary" onClick={handleCreateOrder}>Save Order</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

/* ─── 2. Bakong KHQR Setup & Live Slip Preview ────────────────────── */

export function BakongKhqrSetup({ embedded = false } = {}) {
  const activeCompanyId = useAppStore((s) => s.activeCompanyId);
  const houseKhrPerUsd = useAppStore((s) => s.houseKhrPerUsd);
  const addToast = useAppStore((s) => s.addToast);
  const [settings, setSettings] = useState(null);
  const [previewAmt, setPreviewAmt] = useState('125.00');
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [qrError, setQrError] = useState('');
  const [uploadingQr, setUploadingQr] = useState(false);

  const load = useCallback(async () => {
    if (!activeCompanyId) return;
    const s = await window.api.ecommerce.getSettings(activeCompanyId).catch(() => null);
    setSettings(s);
  }, [activeCompanyId]);

  useEffect(() => { load(); }, [load]);

  const fxRate = Number(houseKhrPerUsd) > 0 ? Number(houseKhrPerUsd) : 4100;
  const usd = Number(previewAmt) || 0;
  const khr = Math.round(usd * fxRate);

  useEffect(() => {
    if (!settings) { setQrDataUrl(''); setQrError(''); return undefined; }
    const hasAccount = Boolean(String(settings.khqrAccountId || '').trim());
    const hasImage = Boolean(String(settings.khqrImagePath || '').trim());
    if (!hasAccount && !hasImage) {
      setQrDataUrl('');
      setQrError('');
      return undefined;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      window.api.ecommerce.khqrPreview({
        imagePath: settings.khqrImagePath || '',
        accountId: settings.khqrAccountId || '',
        merchantName: settings.khqrMerchantName || 'KT Ceramic',
        merchantCity: settings.khqrMerchantCity || 'Phnom Penh',
        amount: settings.khqrCurrency === 'KHR' ? khr : usd,
        currency: settings.khqrCurrency || 'USD',
      }).then((res) => {
        if (cancelled) return;
        setQrDataUrl(res?.dataUrl || '');
        setQrError('');
      }).catch((err) => {
        if (cancelled) return;
        setQrDataUrl('');
        setQrError(err?.message || 'Could not generate KHQR');
      });
    }, 150);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [
    settings,
    settings?.khqrAccountId,
    settings?.khqrMerchantName,
    settings?.khqrMerchantCity,
    settings?.khqrCurrency,
    settings?.khqrImagePath,
    usd,
    khr,
  ]);

  async function handleSave() {
    await window.api.ecommerce.saveSettings(activeCompanyId, settings);
    addToast('Bakong KHQR settings saved', 'success');
  }

  async function handleUploadStaticQr() {
    setUploadingQr(true);
    try {
      const source = await window.api.files.pickImageFile();
      if (!source) return;
      const { relativePath } = await window.api.watermarks.upload(source);
      if (!relativePath) throw new Error('Could not import KHQR image');
      const next = { ...settings, khqrImagePath: relativePath };
      setSettings(next);
      await window.api.ecommerce.saveSettings(activeCompanyId, next);
      addToast('Bank KHQR image saved', 'success');
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setUploadingQr(false);
    }
  }

  async function handleClearStaticQr() {
    const next = { ...settings, khqrImagePath: '' };
    setSettings(next);
    await window.api.ecommerce.saveSettings(activeCompanyId, next);
    addToast('Switched back to generated EMVCo Bakong QR', 'success');
  }

  function handleDownloadQr() {
    if (!qrDataUrl) return;
    const a = document.createElement('a');
    a.href = qrDataUrl;
    a.download = `bakong-khqr-${String(settings?.khqrMerchantName || 'merchant').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`;
    a.click();
  }

  if (!activeCompanyId) {
    return (
      <div className={embedded ? undefined : 'page'}>
        {!embedded ? <PageHeader title="Bakong KHQR" /> : null}
        <NoCompanyState purpose="configure Bakong KHQR" />
      </div>
    );
  }

  const content = settings ? (
    <div className="dash-grid">
      <section className="dash-panel">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <h2 className="section-title" style={{ margin: 0 }}>Merchant Account</h2>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
            <input type="checkbox" checked={settings.khqrEnabled} onChange={(e) => setSettings({ ...settings, khqrEnabled: e.target.checked })} />
            Show KHQR on Invoices &amp; Receipts
          </label>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <label className="field">
            <span className="field__label">Merchant Display Name</span>
            <Input value={settings.khqrMerchantName} onChange={(e) => setSettings({ ...settings, khqrMerchantName: e.target.value })} placeholder="KT Ceramic Co., Ltd" />
          </label>
          <label className="field">
            <span className="field__label">Bakong Account ID</span>
            <Input value={settings.khqrAccountId} onChange={(e) => setSettings({ ...settings, khqrAccountId: e.target.value })} placeholder="e.g. ktceramic@aba or 012345678@aclb" />
          </label>
          <div className="form-grid">
            <label className="field">
              <span className="field__label">Merchant City</span>
              <Input value={settings.khqrMerchantCity} onChange={(e) => setSettings({ ...settings, khqrMerchantCity: e.target.value })} />
            </label>
            <label className="field">
              <span className="field__label">Default Currency</span>
              <Select value={settings.khqrCurrency} onChange={(e) => setSettings({ ...settings, khqrCurrency: e.target.value })}>
                <option value="USD">USD ($)</option>
                <option value="KHR">KHR (៛)</option>
              </Select>
            </label>
          </div>
          <label className="field">
            <span className="field__label">Payment Instructions Note</span>
            <Input value={settings.khqrQrNote} onChange={(e) => setSettings({ ...settings, khqrQrNote: e.target.value })} />
          </label>

          <div className="field">
            <span className="field__label">QR Source</span>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
              <Button size="sm" onClick={() => { void handleUploadStaticQr(); }} disabled={uploadingQr}>
                {uploadingQr ? 'Uploading…' : settings.khqrImagePath ? 'Replace bank KHQR image…' : 'Upload bank KHQR image…'}
              </Button>
              {settings.khqrImagePath ? (
                <Button size="sm" variant="ghost" onClick={() => { void handleClearStaticQr(); }}>Use auto EMVCo QR</Button>
              ) : null}
            </div>
            <span className="field__hint">
              {settings.khqrImagePath
                ? `Using uploaded bank QR (${settings.khqrImagePath.split('/').pop()}). Printed invoices show this exact image.`
                : 'Auto-generates a scannable EMVCo Bakong QR with invoice total when an Account ID is set, or upload your bank app’s static KHQR screenshot.'}
            </span>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <Button variant="primary" onClick={handleSave}>Save KHQR Profile</Button>
          </div>
        </div>
      </section>

      <section className="dash-panel" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
        <div style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <div>
            <h2 className="section-title" style={{ margin: 0 }}>Live KHQR Slip Preview</h2>
            <span className="muted" style={{ fontSize: 11 }}>Rate: 1 USD = {fxRate.toLocaleString()} KHR</span>
          </div>
          <Input type="number" value={previewAmt} onChange={(e) => setPreviewAmt(e.target.value)} style={{ width: 105 }} aria-label="Preview USD amount" />
        </div>
        <div style={{ width: 260, borderRadius: 14, overflow: 'hidden', border: '1px solid var(--c-border)', background: '#fff', color: '#111827', boxShadow: '0 6px 20px rgba(0,0,0,0.06)' }}>
          <div style={{ background: '#e1232e', color: '#fff', padding: '12px 16px', fontWeight: 800, letterSpacing: 1.5, textAlign: 'center', fontSize: 15 }}>
            KHQR
          </div>
          <div style={{ padding: 16 }}>
            <div style={{ fontSize: 12, color: '#6b7280' }}>{settings.khqrMerchantName || 'KT Ceramic'}</div>
            <div style={{ fontSize: 22, fontWeight: 700, marginTop: 2 }}>
              {settings.khqrCurrency === 'KHR' ? `៛ ${khr.toLocaleString()}` : fmtUsd(usd)}
            </div>
            <div style={{ fontSize: 11, color: '#6b7280' }}>
              {settings.khqrCurrency === 'KHR' ? fmtUsd(usd) : `≈ ៛ ${khr.toLocaleString()}`}
            </div>
            <div style={{ margin: '14px auto', width: 164, height: 164, borderRadius: 10, border: '1px solid #e5e7eb', background: '#fff', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', padding: 6 }}>
              {qrDataUrl ? (
                <img src={qrDataUrl} alt="Scannable Bakong KHQR code" style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
              ) : (
                <div style={{ textAlign: 'center', fontSize: 11, color: '#6b7280', padding: 8 }}>
                  <strong style={{ color: '#111827', display: 'block', marginBottom: 4 }}>BAKONG QR</strong>
                  <span>{qrError || 'Enter your Bakong Account ID or upload your bank KHQR image'}</span>
                </div>
              )}
            </div>
            <div style={{ fontSize: 11, textAlign: 'center', color: '#4b5563' }}>{settings.khqrQrNote}</div>
          </div>
        </div>
        {qrDataUrl ? (
          <Button size="sm" onClick={handleDownloadQr}>Download QR PNG</Button>
        ) : null}
      </section>
    </div>
  ) : null;

  if (embedded) return content;

  return (
    <div className="page page--dashboard">
      <PageHeader
        title="Bakong KHQR Payments"
        subtitle="Configure your National Bank of Cambodia Bakong KHQR merchant profile for POS checkout and printable invoices."
      />
      {content}
    </div>
  );
}

/* ─── 3. Telegram Channel & Direct Publishing ─────────────────────── */

export function TelegramChannel({ embedded = false } = {}) {
  const activeCompanyId = useAppStore((s) => s.activeCompanyId);
  const addToast = useAppStore((s) => s.addToast);
  const setActiveModule = useAppStore((s) => s.setActiveModule);
  const [settings, setSettings] = useState(null);
  const [testing, setTesting] = useState(false);
  const [showToken, setShowToken] = useState(false);

  const load = useCallback(async () => {
    if (!activeCompanyId) return;
    const s = await window.api.ecommerce.getSettings(activeCompanyId).catch(() => null);
    setSettings(s);
  }, [activeCompanyId]);

  useEffect(() => { load(); }, [load]);

  async function handleSave() {
    await window.api.ecommerce.saveSettings(activeCompanyId, settings);
    addToast('Telegram channel settings saved', 'success');
  }

  async function handleTest() {
    setTesting(true);
    try {
      await window.api.ecommerce.saveSettings(activeCompanyId, settings);
      await window.api.ecommerce.sendTelegramTest(activeCompanyId);
      addToast('Test message sent to Telegram!', 'success');
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setTesting(false);
    }
  }

  if (!activeCompanyId) {
    return (
      <div className={embedded ? undefined : 'page'}>
        {!embedded ? <PageHeader title="Telegram Channel" /> : null}
        <NoCompanyState purpose="configure Telegram channel" />
      </div>
    );
  }

  const content = settings ? (
    <div className="dash-grid">
      <section className="dash-panel">
        <h2 className="section-title">Bot Connection</h2>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <label className="field">
            <span className="field__label">Telegram Bot Token (from @BotFather)</span>
            <div style={{ display: 'flex', gap: 8 }}>
              <Input
                type={showToken ? 'text' : 'password'}
                value={settings.telegramBotToken}
                onChange={(e) => setSettings({ ...settings, telegramBotToken: e.target.value })}
                placeholder="123456789:ABCdefGHIjklMNO..."
              />
              <Button type="button" onClick={() => setShowToken((v) => !v)}>{showToken ? 'Hide' : 'Show'}</Button>
            </div>
          </label>
          <label className="field">
            <span className="field__label">Target Channel / Group Chat ID</span>
            <Input
              value={settings.telegramChatId}
              onChange={(e) => setSettings({ ...settings, telegramChatId: e.target.value })}
              placeholder="e.g. -1001234567890 or @ktceramic_orders"
            />
            <span className="field__hint">Add your bot as an Admin in the channel or group before sending photos or PDFs.</span>
          </label>

          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 8 }}>
            <Button onClick={handleTest} disabled={testing}>{testing ? 'Sending…' : 'Send Test Message'}</Button>
            <Button variant="primary" onClick={handleSave}>Save Settings</Button>
          </div>
        </div>
      </section>

      <section className="dash-panel">
        <h2 className="section-title">Publish directly from Studios</h2>
        <p className="muted" style={{ fontSize: 13, lineHeight: 1.5, marginTop: 0 }}>
          Once saved here, you can push finished product posts and PDF catalogs straight to this Telegram channel with one click:
        </p>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, padding: '10px 12px', border: '1px solid var(--c-border)', borderRadius: 8 }}>
            <div>
              <strong style={{ fontSize: 13 }}>Social Grid</strong>
              <div className="muted" style={{ fontSize: 12 }}>Send full-resolution product grid posts to Telegram.</div>
            </div>
            <Button size="sm" onClick={() => setActiveModule('socialgrid')}>Open Social Grid</Button>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, padding: '10px 12px', border: '1px solid var(--c-border)', borderRadius: 8 }}>
            <div>
              <strong style={{ fontSize: 13 }}>Catalog Projects</strong>
              <div className="muted" style={{ fontSize: 12 }}>Send generated PDF catalogs straight to customers or sales chat.</div>
            </div>
            <Button size="sm" onClick={() => setActiveModule('catalogprojects')}>Open Catalogs</Button>
          </div>
        </div>
      </section>
    </div>
  ) : null;

  if (embedded) return content;

  return (
    <div className="page page--dashboard">
      <PageHeader
        title="Telegram Channel"
        subtitle="Connect your Telegram bot to publish Social Grid posts and PDF catalogs directly to your channel."
      />
      {content}
    </div>
  );
}

/* ─── 4. Custom Invoice & Document Layout Designer ────────────────── */

export function DocumentLayoutDesigner() {
  return <DocumentDesignerPage />;
}
