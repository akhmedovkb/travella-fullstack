// src/pages/PrivateRoute.jsx
import React from "react";
import SupplierServiceShell from "../components/SupplierServiceShell";
import ServiceProfileGate from "../components/ServiceProfileGate";
import { useLocation, Navigate } from "react-router-dom";

/**
 * Универсальный PrivateRoute.
 * - Для клиента: передай role="client" (проверяется clientToken).
 * - Для провайдера: по умолчанию (проверяется token / providerToken).
 * Никакого прямого рендера Marketplace внутри! Только Navigate.
 */
export default function PrivateRoute({ children, role }) {
  const location = useLocation();
  const requiresProfile = /\/provider\/hotels\//.test(location.pathname) || /^\/(?:ru\/|en\/|uz\/)?dashboard\/(?:services(?:\/|$)|hotels(?:\/|$))/.test(location.pathname);
  const providerToken =
    localStorage.getItem("token") || localStorage.getItem("providerToken");
  const clientToken = localStorage.getItem("clientToken");

  if (role === "client") {
    return clientToken ? children : <Navigate to="/client/login" replace />;
  }

  // Провайдер по умолчанию
  const serviceView = requiresProfile || /\/dashboard\/requests$/.test(location.pathname) || (/\/dashboard\/author-tours$/.test(location.pathname) && new URLSearchParams(location.search).get("inbox") === "1");
  const content = requiresProfile ? <ServiceProfileGate>{children}</ServiceProfileGate> : children;
  return providerToken ? (serviceView ? <SupplierServiceShell>{content}</SupplierServiceShell> : content) : <Navigate to="/login" replace />;
}
