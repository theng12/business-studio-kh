import { useState } from 'react';
import { PageHeader } from '../../components/PageHeader.jsx';
import { PeopleSettingsPanel } from './PeopleSettingsPanel.jsx';
import { PayrollSettings } from './PayrollSettings.jsx';

/**
 * People → HR & Payroll Setup.
 * Houses Attendance/Overtime rules, Work Schedules/Holidays/Leave Types,
 * and Payroll & Tax Rules inside the People module instead of global App Settings.
 */
export function PeopleSetupPage() {
  const [tab, setTab] = useState('rules');

  return (
    <div className="page">
      <PageHeader
        title="HR & Payroll Setup"
        subtitle="Attendance policies, overtime rates, work schedules, leave types, and payroll configuration."
      />

      <div className="settings-subtabs" role="tablist">
        {[
          { key: 'rules', label: 'Attendance & Overtime' },
          { key: 'tables', label: 'Schedules, Holidays & Leave' },
          { key: 'payroll', label: 'Payroll & Tax Rules' },
        ].map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={tab === item.key}
            className={`settings-subtab${tab === item.key ? ' is-active' : ''}`}
            onClick={() => setTab(item.key)}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === 'rules' && <PeopleSettingsPanel view="rules" />}
      {tab === 'tables' && <PeopleSettingsPanel view="tables" />}
      {tab === 'payroll' && (
        <div className="setup-card">
          <PayrollSettings />
        </div>
      )}
    </div>
  );
}
