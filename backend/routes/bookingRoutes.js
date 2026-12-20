// backend/routes/bookingRoutes.js
const express = require("express");
const router = express.Router();

const authenticateToken = require("../middleware/authenticateToken");
const {
  createBooking,
  bookingTelegramStatus,
  toggleTestBookingInbox,
  retryBookingExpiry,
  retryBookingTelegram,
  getProviderBookings,
  getProviderOutgoingBookings,
  getMyBookings,
  getGroupBookings,
  providerQuote,
  acceptBooking,
  rejectBooking,
  cancelBooking,
  confirmBooking,
  confirmBookingByRequester,
  cancelBookingByRequester,
  cancelBookingByProvider,
  // NEW for conveyor
  checkAvailability,
  placeHold,
  getBookingDocs,
  // NEW for payment window
  getBooking,
  markPaid,
  createPaymentOrder,
  requestBookingRefund,
  downloadBookingInvoice,
  downloadBookingVoucher,
  downloadBookingRoomingList,
  downloadBookingItinerary,
} = require("../controllers/bookingController");

function requireProvider(req, res, next) {
  if (req.user?.role !== "provider") {
    return res.status(403).json({ message: "Только для провайдера" });
  }
  next();
}

function requireClient(req, res, next) {
  if (String(req.user?.role || "").toLowerCase() !== "client") {
    return res.status(403).json({ message: "Только для клиента" });
  }
  next();
}

// Создать заявку (клиент/провайдер с токеном)
router.post("/", authenticateToken, createBooking);
router.get("/telegram/status", authenticateToken, bookingTelegramStatus);
router.post("/telegram/test-inbox", authenticateToken, requireProvider, toggleTestBookingInbox);
router.post("/:id(\\d+)/telegram/retry-expiry", authenticateToken, retryBookingExpiry);
router.post("/:id(\\d+)/telegram/retry", authenticateToken, retryBookingTelegram);

// Списки
router.get("/provider", authenticateToken, requireProvider, getProviderBookings);                 // входящие (мои услуги)
router.get("/provider/outgoing", authenticateToken, requireProvider, getProviderOutgoingBookings); // исходящие (я бронирую как провайдер)
router.get("/my", authenticateToken, requireClient, getMyBookings);                               // мои как клиента

// Пакет по group_id (для клиента или провайдера, имеющего отношение к пакету)
// ВАЖНО: ставим ДО маршрута '/:id', чтобы он не перехватывал 'group'
router.get("/group/:group_id", authenticateToken, getGroupBookings);

// Метаданные конкретной брони (любой авторизованный) + автоистечение окна оплаты
// (можно ограничить id цифрами, чтобы точно не ловить другие пути)
router.get("/:id(\\d+)", authenticateToken, getBooking);

// Действия поставщика по входящим
router.post("/:id(\\d+)/accept", authenticateToken, requireProvider, acceptBooking);
router.post("/:id(\\d+)/reject", authenticateToken, requireProvider, rejectBooking);
router.post("/:id(\\d+)/quote", authenticateToken, requireProvider, providerQuote);
router.post("/:id(\\d+)/cancel-by-provider", authenticateToken, requireProvider, cancelBookingByProvider);

// Действия клиента
router.post("/:id(\\d+)/cancel", authenticateToken, requireClient, cancelBooking);
router.post("/:id(\\d+)/confirm", authenticateToken, requireClient, confirmBooking);
// Оплата брони (маркёр после успешного платежа)
router.post("/:id(\\d+)/pay", authenticateToken, markPaid);
router.post("/:id(\\d+)/payment-order", authenticateToken, createPaymentOrder);
router.post("/:id(\\d+)/refund-request", authenticateToken, requestBookingRefund);

// Действия провайдера-заказчика по исходящим
router.post("/:id(\\d+)/confirm-by-requester", authenticateToken, requireProvider, confirmBookingByRequester);
router.post("/:id(\\d+)/cancel-by-requester", authenticateToken, requireProvider, cancelBookingByRequester);

// === Booking Conveyor ===
router.post("/:id(\\d+)/check-availability", authenticateToken, requireProvider, checkAvailability);
router.post("/:id(\\d+)/place-hold", authenticateToken, requireProvider, placeHold);
router.get("/:id(\\d+)/docs", authenticateToken, getBookingDocs);
router.get("/:id(\\d+)/docs/invoice.pdf", authenticateToken, downloadBookingInvoice);
router.get("/:id(\\d+)/docs/voucher.pdf", authenticateToken, downloadBookingVoucher);
router.get("/:id(\\d+)/docs/rooming-list.xlsx", authenticateToken, downloadBookingRoomingList);
router.get("/:id(\\d+)/docs/itinerary.pdf", authenticateToken, downloadBookingItinerary);

module.exports = router;
