import {useDonasBase} from '../../utils/donasNavigation';
// frontend/src/pages/admin/DonasDosasFinanceLayout.jsx

import { NavLink, Outlet } from "react-router-dom";

function Tab({ to, label, end }) {
  return (
    <NavLink
      to={to}
      end={end}
      className={({ isActive }) =>
        [
          "px-3 py-2 rounded-xl text-sm border transition",
          isActive
            ? "bg-black text-white border-black"
            : "bg-white text-gray-700 border-gray-200 hover:bg-gray-50",
        ].join(" ")
      }
    >
      {label}
    </NavLink>
  );
}

export default function DonasDosasFinanceLayout() {
  const base=useDonasBase();
  return (
    <div className="max-w-6xl mx-auto px-4 py-6 space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <div className="text-xs text-gray-500">Управление</div>
          <h1 className="text-2xl font-semibold">{base.startsWith('/tikka/')?'Финансы · DONA’S TIKKA':"Dona’s Dosas — Финансы"}</h1>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <Tab to="" end label="Обзор" />
        <Tab to="months" label="Месяцы" />
        <Tab to="sales" label="Продажи" />
        <Tab to="sales-margin" label="Маржа за месяц" />
        <Tab to="opex" label="Текущие расходы" />
        <Tab to="capex" label="Капитальные расходы" />
        <Tab to="cogs" label="Себестоимость" />
        <Tab to="profit" label="Прибыль и маржа" />
        <Tab to="investor" label="Для инвестора" />
      </div>

      <Outlet />
    </div>
  );
}
