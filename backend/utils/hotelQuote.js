const crypto=require('crypto');
const parseIntSafe=value=>{const n=Number(value);return Number.isInteger(n)&&n>0?n:null;};
function quoteNumber(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function quoteValue(source, paths = []) {
  for (const path of paths) {
    const value = String(path).split('.').reduce((current, key) => current?.[key], source);
    const n = Number(value);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return 0;
}

function normalizeQuoteDate(value) {
  const text = String(value || '').trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : null;
}

// POST /api/hotels/quote
// Authoritative hotel_offer_rates quote shared by booking and author-tour costing.
async function quoteHotelWithDb(req, res, executor, options = {}) {
  const hotelId = parseIntSafe(req.body?.hotel_id ?? req.body?.hotelId);
  const offerId = parseIntSafe(req.body?.offer_id ?? req.body?.offerId);
  if (!hotelId) return res.status(400).json({ error: 'bad_hotel_id' });
  if (!offerId) return res.status(400).json({ error: 'offer_required' });

  const dates = [...new Set((Array.isArray(req.body?.dates) ? req.body.dates : [])
    .map(normalizeQuoteDate)
    .filter(Boolean))].sort();
  if (!dates.length) return res.status(400).json({ error: 'dates_required' });

  const residency = String(req.body?.residency || 'resident').toLowerCase();
  const personKey = residency === 'nonresident' || residency === 'non_resident'
    ? 'nonResident'
    : 'resident';
  const mealPlan = String(req.body?.meal_plan ?? req.body?.mealPlan ?? 'BB').trim().toUpperCase();
  if (!['RO', 'BB', 'HB', 'FB', 'AI', 'UAI'].includes(mealPlan)) {
    return res.status(400).json({ error: 'bad_meal_plan' });
  }

  const requestedRooms = (Array.isArray(req.body?.rooms) ? req.body.rooms : [])
    .map((room) => ({
      type: String(room?.type || room?.room_type || '').trim(),
      occupancy_code: String(room?.occupancy_code || room?.occupancy || 'ROOM').trim().toUpperCase(),
      quantity: Math.max(0, Math.trunc(quoteNumber(room?.quantity, 0))),
    }))
    .filter((room) => room.type && room.quantity > 0);

  try {
    const hotelResult = await executor.query(
      `SELECT id, name, provider_id, currency, rooms, extra_bed_price, taxes, updated_at
         FROM hotels
        WHERE id=$1
        LIMIT 1`,
      [hotelId]
    );
    if (!hotelResult.rowCount) return res.status(404).json({ error: 'hotel_not_found' });

    const offerResult = await executor.query(
        `SELECT o.*, p.name AS provider_name, p.type AS provider_type
           FROM hotel_offers o
           JOIN providers p ON p.id=o.provider_id
          WHERE o.id=$1 AND o.hotel_id=$2 AND o.status='active'
            AND (o.valid_from IS NULL OR o.valid_from <= $4::date)
            AND (o.valid_to IS NULL OR o.valid_to >= $3::date)
          LIMIT 1`,
        [offerId, hotelId, dates[0], dates[dates.length - 1]]
      );
    if (!offerResult.rowCount) return res.status(404).json({ error: 'active_offer_not_found' });
    const selectedOffer = offerResult.rows[0];

    const hotel = hotelResult.rows[0];
    const warnings = [];
    const lines = [];

    if (!requestedRooms.length) warnings.push('room_required');
    {
      const rateResult = await executor.query(
        `SELECT id,inventory_pool_id,room_type,occupancy_code,guest_count,meal_plan,residency,date_from::text,date_to::text,
                amount::numeric,allotment,min_stay,refundable
           FROM hotel_offer_rates
          WHERE offer_id=$1 AND meal_plan=$2
            AND residency IN ($3,'all')
            AND date_from <= $5::date AND date_to >= $4::date
          ORDER BY CASE WHEN residency=$3 THEN 0 ELSE 1 END,date_from DESC,id DESC`,
        [selectedOffer.id, mealPlan, personKey === 'nonResident' ? 'non_resident' : 'resident', dates[0], dates[dates.length - 1]]
      );
      const offerRates = rateResult.rows;
      for (const date of dates) {
        for (const requested of requestedRooms) {
          const rate = offerRates.find((row) => row.room_type === requested.type
            && String(row.occupancy_code || 'ROOM') === requested.occupancy_code
            && date >= row.date_from && date <= row.date_to);
          if (!rate) {
            warnings.push(`rate_missing:${date}:${requested.type}:${requested.occupancy_code}:${mealPlan}:offer`);
            continue;
          }
          const allotment = rate.allotment == null ? null : Math.max(0, Math.trunc(Number(rate.allotment)));
          const unitAmount = quoteNumber(rate.amount, 0);
          lines.push({
            date, rate_id: rate.id, inventory_pool_id: rate.inventory_pool_id, room_type: requested.type,
            occupancy_code: rate.occupancy_code, guest_count: Number(rate.guest_count || 1), meal_plan: mealPlan,
            residency: rate.residency, quantity: requested.quantity, unit_amount: unitAmount,
            subtotal: unitAmount * requested.quantity, refundable: rate.refundable !== false,
            min_stay: Number(rate.min_stay || 1), allotment,
          });
        }
      }
    }

    if (selectedOffer && lines.length) {
      const rateIds = [...new Set(lines.map((line) => Number(line.rate_id)).filter(Boolean))];
      const { rows: reservationRows } = await executor.query(
        `SELECT rate_id,stay_date::text AS stay_date,COALESCE(SUM(quantity),0)::int AS reserved
           FROM hotel_inventory_reservations
          WHERE rate_id=ANY($1::int[])
            AND (status='confirmed' OR (status='held' AND expires_at>NOW()))
          GROUP BY rate_id,stay_date`,
        [rateIds]
      );
      const reservedByRateDate = new Map(reservationRows.map((row) => [`${row.rate_id}:${row.stay_date}`, Number(row.reserved || 0)]));
      const { rows: overrideRows } = await executor.query(
        `SELECT rate_id,stay_date::text AS stay_date,allotment,stop_sell
           FROM hotel_inventory_overrides
          WHERE rate_id=ANY($1::int[]) AND stay_date=ANY($2::date[])`,
        [rateIds, dates]
      );
      const overridesByRateDate = new Map(overrideRows.map((row) => [`${row.rate_id}:${row.stay_date}`, row]));
      for (const line of lines) {
        const reserved = reservedByRateDate.get(`${line.rate_id}:${line.date}`) || 0;
        const override = overridesByRateDate.get(`${line.rate_id}:${line.date}`);
        const effectiveAllotment = override?.allotment != null ? Number(override.allotment) : line.allotment;
        line.stop_sell = override?.stop_sell === true;
        line.allotment = effectiveAllotment;
        line.reserved = reserved;
        line.available = line.stop_sell ? 0 : effectiveAllotment == null ? null : Math.max(0, effectiveAllotment - reserved);
        if (line.stop_sell) warnings.push(`stop_sell:${line.room_type}:${line.date}`);
        if (line.available != null && line.quantity > line.available) warnings.push(`room_stock_exceeded:${line.room_type}:${line.date}`);
        if (dates.length < Number(line.min_stay || 1)) warnings.push(`min_stay_not_met:${line.room_type}:${line.min_stay}`);
      }

      const requestedPoolIds = [...new Set(lines.map((line) => Number(line.inventory_pool_id)).filter((id) => id > 0))];
      const { rows: poolRows } = requestedPoolIds.length ? await executor.query(
        `SELECT id,room_type,base_inventory
           FROM hotel_room_inventory_pools
          WHERE hotel_id=$1 AND id=ANY($2::bigint[]) AND active=true`,
        [hotelId, requestedPoolIds]
      ) : { rows: [] };
      const pools = new Map(poolRows.map((row) => [Number(row.id), row]));
      if (poolRows.length) {
        const poolIds = poolRows.map((row) => Number(row.id));
        const { rows: physicalReservationRows } = await executor.query(
          `SELECT r.inventory_pool_id,hir.stay_date::text AS stay_date,
                  COALESCE(SUM(hir.quantity),0)::int AS reserved
             FROM hotel_inventory_reservations hir
             JOIN hotel_offer_rates r ON r.id=hir.rate_id
             JOIN hotel_offers o ON o.id=r.offer_id
            WHERE o.hotel_id=$1 AND r.inventory_pool_id=ANY($2::bigint[])
              AND hir.stay_date=ANY($3::date[])
              AND (hir.status='confirmed' OR (hir.status='held' AND hir.expires_at>NOW()))
            GROUP BY r.inventory_pool_id,hir.stay_date`,
          [hotelId, requestedPoolIds, dates]
        );
        const physicalReserved = new Map(physicalReservationRows.map((row) => [`${row.inventory_pool_id}:${row.stay_date}`, Number(row.reserved || 0)]));
        const { rows: physicalOverrideRows } = await executor.query(
          `SELECT pool_id,stay_date::text AS stay_date,inventory,stop_sell
             FROM hotel_room_inventory_overrides
            WHERE pool_id=ANY($1::bigint[]) AND stay_date=ANY($2::date[])`,
          [poolIds, dates]
        );
        const physicalOverrides = new Map(physicalOverrideRows.map((row) => [`${row.pool_id}:${row.stay_date}`, row]));
        const requestedByPoolDate = new Map();
        for (const line of lines) {
          if (!line.inventory_pool_id) continue;
          const key = `${line.inventory_pool_id}:${line.date}`;
          requestedByPoolDate.set(key, (requestedByPoolDate.get(key) || 0) + line.quantity);
        }
        for (const line of lines) {
          const pool = pools.get(Number(line.inventory_pool_id));
          if (!pool) continue;
          const override = physicalOverrides.get(`${pool.id}:${line.date}`);
          const capacity = override?.inventory == null ? Number(pool.base_inventory) : Number(override.inventory);
          const reserved = physicalReserved.get(`${pool.id}:${line.date}`) || 0;
          const physicalAvailable = override?.stop_sell === true ? 0 : Math.max(0, capacity - reserved);
          line.physical_inventory = capacity;
          line.physical_available = physicalAvailable;
          line.available = line.available == null ? physicalAvailable : Math.min(line.available, physicalAvailable);
          line.stop_sell = line.stop_sell || override?.stop_sell === true;
          if (override?.stop_sell === true) warnings.push(`stop_sell:${line.room_type}:${line.date}`);
          const totalRequested = requestedByPoolDate.get(`${pool.id}:${line.date}`) || line.quantity;
          if (totalRequested > physicalAvailable) warnings.push(`room_stock_exceeded:${line.room_type}:${line.date}`);
        }

        const { rows: allocationRows } = await executor.query(
          `SELECT pool_id,date_from::text,date_to::text,allotment
             FROM hotel_supplier_inventory_allocations
            WHERE hotel_id=$1 AND provider_id=$2 AND pool_id=ANY($3::bigint[]) AND active=true
              AND date_from <= $5::date AND date_to >= $4::date
            ORDER BY updated_at DESC,id DESC`,
          [hotelId, selectedOffer.provider_id, poolIds, dates[0], dates[dates.length - 1]]
        );
        const { rows: supplierReservationRows } = await executor.query(
          `SELECT r.inventory_pool_id,hir.stay_date::text AS stay_date,COALESCE(SUM(hir.quantity),0)::int AS reserved
             FROM hotel_inventory_reservations hir
             JOIN hotel_offer_rates r ON r.id=hir.rate_id JOIN hotel_offers o ON o.id=r.offer_id
            WHERE o.hotel_id=$1 AND o.provider_id=$2 AND r.inventory_pool_id=ANY($3::bigint[])
              AND hir.stay_date=ANY($4::date[]) AND (hir.status='confirmed' OR (hir.status='held' AND hir.expires_at>NOW()))
            GROUP BY r.inventory_pool_id,hir.stay_date`,
          [hotelId, selectedOffer.provider_id, poolIds, dates]
        );
        const supplierReserved = new Map(supplierReservationRows.map((row) => [`${row.inventory_pool_id}:${row.stay_date}`, Number(row.reserved || 0)]));
        for (const line of lines) {
          if (!line.inventory_pool_id) continue;
          const allocation = allocationRows.find((row) => Number(row.pool_id) === Number(line.inventory_pool_id)
            && line.date >= row.date_from && line.date <= row.date_to);
          if (!allocation) {
            if (selectedOffer.is_direct === true) continue;
            line.supplier_allotment = 0;
            line.supplier_available = 0;
            line.available = 0;
            warnings.push(`supplier_allocation_exceeded:${line.room_type}:${line.date}`);
            continue;
          }
          const reserved = supplierReserved.get(`${line.inventory_pool_id}:${line.date}`) || 0;
          const available = Math.max(0, Number(allocation.allotment) - reserved);
          line.supplier_allotment = Number(allocation.allotment);
          line.supplier_available = available;
          line.available = line.available == null ? available : Math.min(line.available, available);
          const totalRequested = requestedByPoolDate.get(`${line.inventory_pool_id}:${line.date}`) || line.quantity;
          if (totalRequested > available) warnings.push(`supplier_allocation_exceeded:${line.room_type}:${line.date}`);
        }
      }
    }

    const roomsSubtotal = lines.reduce((sum, line) => sum + line.subtotal, 0);
    const nights = dates.length;
    const extraBeds = Math.max(0, Math.trunc(quoteNumber(req.body?.extra_beds ?? req.body?.extraBeds, 0)));
    const pax = Math.max(1, Math.trunc(quoteNumber(req.body?.pax, 1)));
    const taxes = hotel.taxes && typeof hotel.taxes === 'object' ? hotel.taxes : {};
    const extraBedUnit = quoteValue({ hotel, taxes }, [
      'hotel.extra_bed_price', 'taxes.extra_bed_price', 'taxes.extraBedPrice'
    ]);
    const allTaxesIncluded = selectedOffer?.terms?.taxes_included === true;
    const feePerPerson = allTaxesIncluded ? 0 : personKey === 'resident'
      ? quoteValue(taxes, ['touristTax.residentPerNight', 'tourism_fee_resident'])
      : quoteValue(taxes, ['touristTax.nonResidentPerNight', 'tourism_fee_nonresident']);
    const extraBedsTotal = extraBeds * extraBedUnit * nights;
    const tourismFee = pax * feePerPerson * nights;
    const vatIncluded = allTaxesIncluded || taxes.vatIncluded === true || taxes.vat_included === true;
    const vatRate = quoteNumber(taxes.vatRate ?? taxes.vat_rate, 0);
    const vat = !vatIncluded && vatRate > 0 ? Math.round((roomsSubtotal + extraBedsTotal) * vatRate / 100) : 0;
    const total = roomsSubtotal + extraBedsTotal + tourismFee + vat;
    const currency = String(selectedOffer?.currency || hotel.currency || 'UZS').toUpperCase();
    const usdUzs = quoteNumber(req.body?.fx?.usd_uzs ?? req.body?.usd_rate, 0);
    const totalUzs = currency === 'UZS' ? total : currency === 'USD' && usdUzs > 0 ? total * usdUzs : null;
    if (!options.sourceCurrencyOnly && currency === 'USD' && usdUzs <= 0) warnings.push('usd_rate_required');
    if (!(options.sourceCurrencyOnly ? ['UZS','USD','INR','EUR','GBP'] : ['UZS','USD']).includes(currency)) warnings.push(`unsupported_currency:${currency}`);

    const uniqueWarnings = [...new Set(warnings)];
    const versionSource = JSON.stringify({
      hotel_id: hotel.id,
      hotel_updated_at: hotel.updated_at,
      offer: selectedOffer ? [selectedOffer.id, selectedOffer.provider_id, selectedOffer.updated_at] : null,
      dates,
      rooms: requestedRooms,
      meal_plan: mealPlan,
      residency: personKey,
      extra_beds: extraBeds,
      pax,
      fx_usd_uzs: usdUzs || null,
      totals: { roomsSubtotal, extraBedsTotal, tourismFee, vat, total, totalUzs },
    });
    const quoteVersion = crypto.createHash('sha256').update(versionSource).digest('hex').slice(0, 16);

    return res.json({
      valid: uniqueWarnings.length === 0,
      quote_version: quoteVersion,
      quoted_at: new Date().toISOString(),
      hotel: { id: hotel.id, name: hotel.name, provider_id: selectedOffer?.provider_id || hotel.provider_id || null },
      offer: selectedOffer ? {
        id: selectedOffer.id, provider_id: selectedOffer.provider_id,
        provider_name: selectedOffer.provider_name, supplier_type: selectedOffer.supplier_type,
        is_direct: selectedOffer.is_direct === true,
      } : null,
      rate_source: 'hotel_offer_rates',
      currency,
      nights,
      dates,
      lines,
      totals: {
        rooms: roomsSubtotal,
        extra_beds: extraBedsTotal,
        tourism_fee: tourismFee,
        vat,
        total,
        total_uzs: totalUzs,
      },
      tax_details: { extra_bed_unit: extraBedUnit, tourism_fee_per_person: feePerPerson, vat_included: vatIncluded, vat_rate: vatRate },
      fx: currency === 'USD' ? { usd_uzs: usdUzs || null } : null,
      warnings: uniqueWarnings,
    });
  } catch (error) {
    console.error('quoteHotel error', error);
    return res.status(500).json({ error: 'hotel_quote_failed' });
  }
}


module.exports={quoteHotelWithDb};
