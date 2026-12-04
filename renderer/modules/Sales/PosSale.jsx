import { useEffect, useMemo, useState } from 'react';
import { useAppStore } from '../../store/index.js';
import { Badge, Button, Input, Modal, Select } from '../../components/ui.jsx';
import { CustomerPicker } from '../../components/EntityPickers.jsx';
import { PrintPreviewModal } from '../../components/PrintPreviewModal.jsx';
import { appImageSrc } from '../../lib/imageUrl.js';
import { NoCompanyState } from '../Companies/NoCompanyState.jsx';

function fmtUsd(n) {
  const v = Number(n) || 0;
  return `$ ${v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function PosSale() {
  const activeCompanyId = useAppStore((s) => s.activeCompanyId);
  const addToast = useAppStore((s) => s.addToast);
  const houseKhrPerUsd = useAppStore((s) => s.houseKhrPerUsd) || 4100;

  const [products, setProducts] = useState([]);
  const [branches, setBranches] = useState([]);
  const [promotions, setPromotions] = useState([]);
  const [branchId, setBranchId] = useState('');
  const [query, setQuery] = useState('');
  const [inStockOnly, setInStockOnly] = useState(false);

  const [cart, setCart] = useState([]); // [{ product, qty, unitPrice }]
  const [notes, setNotes] = useState('');
  const [promoId, setPromoId] = useState('');
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('cash');
  const [tenderedUsd, setTenderedUsd] = useState('');
  const [tenderedKhr, setTenderedKhr] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [lastReceipt, setLastReceipt] = useState(null);
  const [printReceiptOpen, setPrintReceiptOpen] = useState(false);

  // Tile / Construction Area Calculator (m2 -> boxes + wastage)
  const [calcOpen, setCalcOpen] = useState(false);
  const [areaM2, setAreaM2] = useState('25');
  const [boxM2, setBoxM2] = useState('1.44');
  const [wastagePct, setWastagePct] = useState('10');

  useEffect(() => {
    if (!activeCompanyId) return;
    let alive = true;
    Promise.all([
      window.api.products.list(activeCompanyId, {}).catch(() => []),
      window.api.branches?.list?.(activeCompanyId).catch(() => []) ?? Promise.resolve([]),
      window.api.sales.listPromotions(activeCompanyId).catch(() => []),
    ]).then(([prods, brs, promos]) => {
      if (!alive) return;
      setProducts(Array.isArray(prods) ? prods : []);
      const bList = Array.isArray(brs) ? brs : [];
      setBranches(bList);
      if (bList.length && !branchId) setBranchId(bList[0].id);
      setPromotions((Array.isArray(promos) ? promos : []).filter((p) => p.active));
    });
    return () => { alive = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCompanyId]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return products.filter((p) => {
      if (inStockOnly && !(Number(p.stockQty) > 0)) return false;
      if (!q) return true;
      return (
        String(p.name || '').toLowerCase().includes(q)
        || String(p.sku || '').toLowerCase().includes(q)
        || String(p.barcode || '').toLowerCase().includes(q)
      );
    });
  }, [products, query, inStockOnly]);

  function addToCart(product) {
    setCart((prev) => {
      const idx = prev.findIndex((i) => i.product.id === product.id);
      if (idx >= 0) {
        return prev.map((item, i) => (i === idx ? { ...item, qty: item.qty + 1 } : item));
      }
      return [...prev, { product, qty: 1, unitPrice: Number(product.priceRetail) || 0 }];
    });
  }

  function setQty(productId, delta) {
    setCart((prev) => prev
      .map((item) => (item.product.id === productId ? { ...item, qty: item.qty + delta } : item))
      .filter((item) => item.qty > 0));
  }

  function handleSearchKeyDown(e) {
    if (e.key !== 'Enter') return;
    const q = query.trim().toLowerCase();
    if (!q) return;
    const exact = products.find(
      (p) => String(p.barcode || '').trim().toLowerCase() === q
        || String(p.sku || '').trim().toLowerCase() === q,
    );
    if (exact) {
      e.preventDefault();
      addToCart(exact);
      setQuery('');
      addToast(`Added ${exact.name || exact.sku}`, 'info');
    }
  }

  const subtotal = useMemo(
    () => Math.round(cart.reduce((s, i) => s + i.qty * i.unitPrice, 0) * 100) / 100,
    [cart],
  );

  const selectedPromo = promotions.find((p) => p.id === promoId) || null;
  const discountTotal = useMemo(() => {
    if (!selectedPromo || subtotal < (selectedPromo.minOrderAmount || 0)) return 0;
    if (selectedPromo.kind === 'fixed') return Math.min(subtotal, selectedPromo.value);
    return Math.round((subtotal * selectedPromo.value / 100) * 100) / 100;
  }, [selectedPromo, subtotal]);

  const grandTotal = Math.max(0, Math.round((subtotal - discountTotal) * 100) / 100);
  const itemCount = cart.reduce((s, i) => s + i.qty, 0);

  const paidEquivalentUsd = (Number(tenderedUsd) || 0) + ((Number(tenderedKhr) || 0) / houseKhrPerUsd);
  const changeUsd = Math.max(0, Math.round((paidEquivalentUsd - grandTotal) * 100) / 100);
  const changeKhr = Math.round(changeUsd * houseKhrPerUsd);
  const calcBoxes = (() => {
    const a = Number(areaM2) || 0;
    const b = Number(boxM2) || 0;
    const w = Math.max(0, Number(wastagePct) || 0);
    if (!(a > 0) || !(b > 0)) return 0;
    return Math.ceil((a * (1 + w / 100)) / b);
  })();

  async function handleCheckout() {
    if (!cart.length || submitting) return;
    setSubmitting(true);
    try {
      const doc = await window.api.sales.createDoc({
        companyId: activeCompanyId,
        branchId: branchId || null,
        docType: 'pos',
        customerName,
        customerPhone,
        paymentMethod,
        promoId: selectedPromo?.id || null,
        promoCode: selectedPromo?.code || '',
        discountTotal,
        paidTotal: grandTotal,
        notes,
        lines: cart.map((i) => ({
          productId: i.product.id,
          sku: i.product.sku,
          name: i.product.name || i.product.sku,
          unit: i.product.unit || '',
          qty: i.qty,
          unitPrice: i.unitPrice,
        })),
      });
      setLastReceipt(doc);
      setCart([]);
      setNotes('');
      setPromoId('');
      setCustomerName('');
      setCustomerPhone('');
      setTenderedUsd('');
      setTenderedKhr('');
      setCheckoutOpen(false);
      addToast(`POS Sale ${doc.docNumber} completed (${fmtUsd(doc.grandTotal)})`, 'success');
      const fresh = await window.api.products.list(activeCompanyId, {}).catch(() => null);
      if (Array.isArray(fresh)) setProducts(fresh);
    } catch (err) {
      addToast(`Checkout failed: ${err.message}`, 'error');
    } finally {
      setSubmitting(false);
    }
  }

  if (!activeCompanyId) {
    return (
      <div className="page">
        <NoCompanyState purpose="record POS sales" />
      </div>
    );
  }

  return (
    <div className="page" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 340px', gap: 18, alignItems: 'start' }}>
      {/* Left: Menu & products */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
          <div>
            <h1 style={{ margin: 0, fontSize: 22, fontWeight: 700 }}>Menu &amp; products</h1>
            <p className="muted" style={{ margin: '2px 0 0', fontSize: 13 }}>
              Scan a barcode or tap any product to add. Stock deducts automatically at checkout.
            </p>
          </div>
          {branches.length > 0 ? (
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 200 }}>
              <span className="muted" style={{ fontSize: 11, fontWeight: 600 }}>Warehouse / Branch</span>
              <Select value={branchId} onChange={(e) => setBranchId(e.target.value)}>
                {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </Select>
            </label>
          ) : null}
        </div>

        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleSearchKeyDown}
            placeholder="Scan barcode or search by name, SKU…"
            style={{ flex: 1 }}
          />
          <Button size="sm" onClick={() => setCalcOpen(true)} title="Calculate tile boxes from room m² + wastage %">
            m² Calculator
          </Button>
          <label
            style={{
              display: 'inline-flex', alignItems: 'center', gap: 7, padding: '7px 12px',
              border: '1px solid var(--c-border)', borderRadius: 8, background: 'var(--c-surface)',
              fontSize: 13, cursor: 'pointer', whiteSpace: 'nowrap',
            }}
          >
            <input type="checkbox" checked={inStockOnly} onChange={(e) => setInStockOnly(e.target.checked)} />
            In stock only
          </label>
        </div>

        {filtered.length === 0 ? (
          <div className="dash-panel" style={{ padding: 36, textAlign: 'center' }}>
            <p className="muted" style={{ margin: 0 }}>
              {products.length === 0 ? 'No products in this company yet. Add products in Product Library first.' : 'No products match your search.'}
            </p>
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(175px, 1fr))', gap: 12 }}>
            {filtered.map((p) => {
              const stock = p.stockQty;
              const inStock = stock == null ? null : Number(stock) > 0;
              const imgSrc = appImageSrc(p.mainDisplayPath || p.mainImagePath, p.mainDisplayStamp || p.updatedAt, { w: 240 });
              return (
                <div
                  key={p.id}
                  onClick={() => addToCart(p)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); addToCart(p); } }}
                  style={{
                    border: '1px solid var(--c-border)', borderRadius: 12, background: 'var(--c-surface)',
                    padding: 10, display: 'flex', flexDirection: 'column', gap: 8, cursor: 'pointer',
                    position: 'relative', transition: 'border-color 120ms ease',
                  }}
                >
                  <div style={{
                    height: 118, borderRadius: 8, background: 'var(--c-bg-subtle, rgba(127,127,127,0.06))',
                    display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', position: 'relative',
                  }}>
                    {imgSrc ? (
                      <img src={imgSrc} alt="" style={{ width: '100%', height: '100%', objectFit: 'contain' }} loading="lazy" />
                    ) : (
                      <span className="muted" style={{ fontSize: 11 }}>No image</span>
                    )}
                    <span style={{ position: 'absolute', top: 6, left: 6 }}>
                      {inStock === true ? (
                        <Badge tone="emerald">In stock: {stock}</Badge>
                      ) : inStock === false ? (
                        <Badge tone="amber">Out of stock</Badge>
                      ) : null}
                    </span>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 2, flex: 1 }}>
                    <div style={{ fontSize: 13, fontWeight: 600, lineHeight: 1.3, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                      {p.name || p.sku}
                    </div>
                    <div className="muted" style={{ fontSize: 11 }}>{p.sku}</div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 2 }}>
                    <strong style={{ fontSize: 14 }}>{fmtUsd(p.priceRetail)}</strong>
                    <span
                      style={{
                        width: 24, height: 24, borderRadius: 6, display: 'inline-flex',
                        alignItems: 'center', justifyContent: 'center',
                        background: 'var(--c-hover-bg)', fontWeight: 700, fontSize: 15,
                      }}
                    >+</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Right: Sticky New Order Cart */}
      <aside
        className="dash-panel"
        style={{
          position: 'sticky', top: 16, display: 'flex', flexDirection: 'column',
          gap: 14, minHeight: 460, padding: 16,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid var(--c-border)', paddingBottom: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <strong style={{ fontSize: 15 }}>New Order</strong>
            <Badge>{itemCount}</Badge>
          </div>
          {cart.length > 0 ? (
            <Button size="sm" variant="ghost" onClick={() => setCart([])}>Clear</Button>
          ) : null}
        </div>

        {cart.length === 0 ? (
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', textAlign: 'center', padding: '24px 10px' }}>
            <strong style={{ fontSize: 14, marginBottom: 4 }}>Ready for the next order</strong>
            <span className="muted" style={{ fontSize: 12 }}>No items yet — tap a product to add</span>
          </div>
        ) : (
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 10, maxHeight: 340, overflowY: 'auto' }}>
            {cart.map((item) => (
              <div
                key={item.product.id}
                style={{
                  display: 'flex', alignItems: 'center', gap: 8, paddingBottom: 8,
                  borderBottom: '1px solid var(--c-border)',
                }}
              >
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {item.product.name || item.product.sku}
                  </div>
                  <div className="muted" style={{ fontSize: 11 }}>
                    {item.product.sku} · {fmtUsd(item.unitPrice)}
                  </div>
                </div>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <Button size="sm" onClick={() => setQty(item.product.id, -1)} aria-label="Decrease quantity">−</Button>
                  <span style={{ minWidth: 22, textAlign: 'center', fontSize: 13, fontWeight: 600 }}>{item.qty}</span>
                  <Button size="sm" onClick={() => setQty(item.product.id, 1)} aria-label="Increase quantity">+</Button>
                </div>
              </div>
            ))}
          </div>
        )}

        {promotions.length > 0 ? (
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span className="muted" style={{ fontSize: 11, fontWeight: 600 }}>Promotion</span>
            <Select value={promoId} onChange={(e) => setPromoId(e.target.value)}>
              <option value="">No promotion</option>
              {promotions.map((pr) => (
                <option key={pr.id} value={pr.id}>
                  {pr.name} ({pr.kind === 'fixed' ? `$${pr.value} off` : `${pr.value}% off`})
                </option>
              ))}
            </Select>
          </label>
        ) : null}

        <Input
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Order notes…"
        />

        <div style={{ borderTop: '1px solid var(--c-border)', paddingTop: 12, display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13 }}>
            <span className="muted">Subtotal</span>
            <span>{fmtUsd(subtotal)}</span>
          </div>
          {discountTotal > 0 ? (
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13 }}>
              <span className="muted">Discount</span>
              <span>− {fmtUsd(discountTotal)}</span>
            </div>
          ) : null}
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 16, fontWeight: 700, marginTop: 2 }}>
            <span>Total</span>
            <span>{fmtUsd(grandTotal)}</span>
          </div>
          <Button
            variant="primary"
            disabled={cart.length === 0}
            onClick={() => setCheckoutOpen(true)}
            style={{ width: '100%', marginTop: 6, justifyContent: 'center' }}
          >
            Checkout →
          </Button>
        </div>
      </aside>

      {/* Checkout Modal */}
      <Modal open={checkoutOpen} title="Complete POS Sale" onClose={() => setCheckoutOpen(false)}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 16, fontWeight: 700 }}>
            <span>Amount due ({itemCount} item{itemCount === 1 ? '' : 's'})</span>
            <span>{fmtUsd(grandTotal)}</span>
          </div>
          <label className="field">
            <span className="field__label">Payment method</span>
            <Select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)}>
              <option value="cash">Cash (USD / KHR)</option>
              <option value="aba">ABA / KHQR</option>
              <option value="split">Split (Cash + ABA)</option>
              <option value="bank">Bank transfer</option>
              <option value="card">Card</option>
            </Select>
          </label>
          <div className="form-grid">
            <label className="field">
              <span className="field__label">Received USD</span>
              <Input type="number" min="0" step="0.01" value={tenderedUsd} onChange={(e) => setTenderedUsd(e.target.value)} placeholder={grandTotal.toFixed(2)} />
            </label>
            <label className="field">
              <span className="field__label">Received KHR (1$ = {houseKhrPerUsd.toLocaleString()} ៛)</span>
              <Input type="number" min="0" step="100" value={tenderedKhr} onChange={(e) => setTenderedKhr(e.target.value)} placeholder="0" />
            </label>
          </div>
          {paidEquivalentUsd > 0 ? (
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 10px', borderRadius: 8, background: 'var(--c-hover-bg)', fontSize: 13 }}>
              <span>Change due</span>
              <strong>{fmtUsd(changeUsd)} ({changeKhr.toLocaleString()} ៛)</strong>
            </div>
          ) : null}
          <label className="field">
            <span className="field__label">Customer (optional)</span>
            <CustomerPicker
              companyId={activeCompanyId}
              value=""
              onSelect={(c) => {
                setCustomerName(c?.name || '');
                setCustomerPhone(c?.phone || '');
              }}
              emptyLabel="Walk-in customer"
            />
          </label>
          <div className="form-grid">
            <label className="field">
              <span className="field__label">Customer name</span>
              <Input value={customerName} onChange={(e) => setCustomerName(e.target.value)} placeholder="Walk-in customer" />
            </label>
            <label className="field">
              <span className="field__label">Phone</span>
              <Input value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} placeholder="012 345 678" />
            </label>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 8 }}>
            <Button onClick={() => setCheckoutOpen(false)}>Cancel</Button>
            <Button variant="primary" disabled={submitting} onClick={handleCheckout}>
              {submitting ? 'Completing…' : `Confirm ${fmtUsd(grandTotal)}`}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Receipt confirmation */}
      <Modal open={Boolean(lastReceipt)} title={`Receipt · ${lastReceipt?.docNumber || ''}`} onClose={() => setLastReceipt(null)}>
        {lastReceipt ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <p style={{ margin: 0 }}>
              Sale <strong>{lastReceipt.docNumber}</strong> recorded ({lastReceipt.paymentMethod?.toUpperCase()}).
            </p>
            <div style={{ border: '1px solid var(--c-border)', borderRadius: 8, padding: 12, fontSize: 13 }}>
              {(lastReceipt.lines || []).map((l) => (
                <div key={l.id} style={{ display: 'flex', justifyContent: 'space-between', padding: '3px 0' }}>
                  <span>{l.qty} × {l.name}</span>
                  <strong>{fmtUsd(l.lineTotal)}</strong>
                </div>
              ))}
              <div style={{ borderTop: '1px solid var(--c-border)', marginTop: 8, paddingTop: 8, display: 'flex', justifyContent: 'space-between', fontWeight: 700 }}>
                <span>Total</span>
                <span>{fmtUsd(lastReceipt.grandTotal)}</span>
              </div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <Button onClick={() => setPrintReceiptOpen(true)}>Print Preview (80mm / A4)</Button>
              <Button variant="primary" onClick={() => setLastReceipt(null)}>Done</Button>
            </div>
          </div>
        ) : null}
      </Modal>

      <PrintPreviewModal
        open={printReceiptOpen && Boolean(lastReceipt)}
        onClose={() => setPrintReceiptOpen(false)}
        doc={lastReceipt}
        defaultPaperSize="80mm"
      />

      {/* Tile / Construction Area Calculator */}
      <Modal open={calcOpen} title="Tile & Area Calculator (m² → Boxes)" onClose={() => setCalcOpen(false)}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="form-grid">
            <label className="field">
              <span className="field__label">Room / Wall Area (m²)</span>
              <Input type="number" min="0" step="0.1" value={areaM2} onChange={(e) => setAreaM2(e.target.value)} />
            </label>
            <label className="field">
              <span className="field__label">Coverage per Box (m²)</span>
              <Input type="number" min="0.01" step="0.01" value={boxM2} onChange={(e) => setBoxM2(e.target.value)} />
            </label>
          </div>
          <label className="field">
            <span className="field__label">Cutting / Breakage Wastage (%)</span>
            <Input type="number" min="0" max="50" step="1" value={wastagePct} onChange={(e) => setWastagePct(e.target.value)} />
          </label>
          <div style={{ padding: 14, borderRadius: 10, border: '1px solid var(--c-border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <div className="muted" style={{ fontSize: 12 }}>Recommended order quantity</div>
              <div style={{ fontSize: 22, fontWeight: 700 }}>{calcBoxes} box{calcBoxes === 1 ? '' : 'es'}</div>
            </div>
            <div className="muted" style={{ fontSize: 12, textAlign: 'right' }}>
              Covers {(calcBoxes * (Number(boxM2) || 0)).toFixed(2)} m²
            </div>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <Button variant="primary" onClick={() => setCalcOpen(false)}>Done</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
