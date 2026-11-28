import {useDonasBase} from '../../utils/donasNavigation';
// frontend/src/pages/admin/DonasDosasMenuLayout.jsx
import { NavLink, Outlet } from "react-router-dom";

export default function DonasDosasMenuLayout() {
  const base=useDonasBase();
  const tabs = [
    { to: `${base}/menu/ingredients`, label: "Ингредиенты" },
    { to: `${base}/menu/items`, label: "Блюда и рецептуры" },
    { to: `${base}/menu/builder`, label: "Цены и маржа" },
  ];

  return (
    <div className="max-w-6xl mx-auto">
      <div className="flex flex-wrap items-center gap-2 mb-4">
        {tabs.map((t) => (
          <NavLink
            key={t.to}
            to={t.to}
            className={({ isActive }) =>
              [
                "px-3 py-1.5 rounded-lg text-sm border transition",
                isActive ? "bg-orange-500 text-white border-orange-500" : "bg-white text-gray-700 border-gray-200 hover:bg-gray-50",
              ].join(" ")
            }
          >
            {t.label}
          </NavLink>
        ))}
      </div>

      <Outlet />
    </div>
  );
}
