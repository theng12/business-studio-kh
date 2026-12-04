import { useCallback, useEffect, useState } from 'react';
import { useAppStore } from '../../store/index.js';
import { PageHeader } from '../../components/PageHeader.jsx';
import { Button } from '../../components/ui.jsx';
import { NoCompanyState } from '../Companies/NoCompanyState.jsx';

function fmtUsd(n) {
  const v = Number(n) || 0;
  return `$ ${v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
function fmtNum(n) {
  return (Number(n) || 0).toLocaleString();
}

export function PeopleOverview() {
  const activeCompanyId = useAppStore((s) => s.activeCompanyId);
  const setActiveModule = useAppStore((s) => s.setActiveModule);
  const [data, setData] = useState(null);

  const load = useCallback(async () => {
    if (!activeCompanyId) return;
    const res = await window.api.people.overview(activeCompanyId).catch(() => null);
    setData(res);
  }, [activeCompanyId]);

  useEffect(() => { load(); }, [load]);

  if (!activeCompanyId) return <div className="page"><PageHeader title="People Overview" /><NoCompanyState purpose="view people & HR overview" /></div>;

  const d = data || {
    totalStaff: 0, activeStaff: 0, pendingLeave: 0, openLoansCount: 0,
    openLoansUsd: 0, activeVehicles: 0, fillsLast30d: 0,
  };

  return (
    <div className="page page--dashboard">
      <PageHeader
        title="People & Fleet Overview"
        subtitle="Staff directory, leave approvals, payroll loans, and fleet fuel activity."
        actions={<Button size="sm" onClick={load}>Refresh</Button>}
      />

      <div className="stat-grid">
        <div className="stat-card">
          <div className="stat-card__label">Active Staff</div>
          <div className="stat-card__value">{fmtNum(d.activeStaff)}</div>
          <div className="stat-card__hint">{fmtNum(d.totalStaff)} total records</div>
        </div>
        <div className="stat-card">
          <div className="stat-card__label">Pending Leave</div>
          <div className="stat-card__value" style={{ color: d.pendingLeave > 0 ? '#d97706' : undefined }}>{fmtNum(d.pendingLeave)}</div>
        </div>
        <div className="stat-card">
          <div className="stat-card__label">Open Staff Loans</div>
          <div className="stat-card__value">{fmtUsd(d.openLoansUsd)}</div>
          <div className="stat-card__hint">{fmtNum(d.openLoansCount)} active loans</div>
        </div>
        <div className="stat-card">
          <div className="stat-card__label">Fleet &amp; Fuel (30d)</div>
          <div className="stat-card__value">{fmtNum(d.activeVehicles)}</div>
          <div className="stat-card__hint">{fmtNum(d.fillsLast30d)} fill-ups in 30d</div>
        </div>
      </div>

      <section className="dash-panel">
        <h2 className="section-title">Quick actions</h2>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <Button size="sm" onClick={() => setActiveModule('staff')}>Staff Directory</Button>
          <Button size="sm" onClick={() => setActiveModule('attendance')}>Attendance</Button>
          <Button size="sm" onClick={() => setActiveModule('leave')}>Leave Requests</Button>
          <Button size="sm" onClick={() => setActiveModule('payroll')}>Payroll</Button>
          <Button size="sm" onClick={() => setActiveModule('loans')}>Staff Loans</Button>
          <Button size="sm" onClick={() => setActiveModule('fueloverview')}>Fleet &amp; Fuel Overview</Button>
        </div>
      </section>
    </div>
  );
}
