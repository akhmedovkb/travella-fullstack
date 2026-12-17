const rules = require('../config/supplierRules.json');
const record = x => x && typeof x === 'object' && !Array.isArray(x);
function validOptions(value) {
  if (value === undefined) return true;
  if (!record(value) || Object.keys(value).some(k => !['vehicle','duration','traits','extras'].includes(k))) return false;
  if ('vehicle' in value && !rules.vehicles.includes(value.vehicle)) return false;
  if ('duration' in value && !rules.durations.includes(value.duration)) return false;
  if ('extras' in value && (!Array.isArray(value.extras) || value.extras.length !== new Set(value.extras).size ||
      !value.extras.every(k => rules.extras.includes(k)))) return false;
  return !('traits' in value) || (record(value.traits) && Object.entries(value.traits).every(([k,fee]) =>
    Object.hasOwn(rules.traits,k) && Number.isFinite(fee) && fee >= 0 && fee <= 1e12));
}

function validateServiceOptions(req,res,next) {
  const rows = [req.body, ...(Array.isArray(req.body?.items) ? req.body.items : [])];
  for (const row of rows) {
    let d = row?.details;
    if (typeof d === 'string') { try { d = JSON.parse(d); } catch { continue; } }
    if (!validOptions(d?.service_options)) {
      return res.status(400).json({code:'INVALID_SERVICE_OPTIONS',message:'Проверьте условия услуги и суммы доплат.'});
    }
  }
  return next();
}

// Applied before count and pagination. Presence includes a zero surcharge.
function optionsWhere(query, params) {
  const conditions = [];
  for (const key of new Set(String(query.traits || '').split(','))) {
    if (Object.hasOwn(rules.traits,key)) {
      conditions.push("(s.details::jsonb #> '{service_options,traits}') ? $" + params.push(key) + '::text');
    }
  }
  for (const key of ['vehicle','duration']) {
    if (rules[key+'s'].includes(query[key])) {
      conditions.push("s.details::jsonb #>> '{service_options,"+key+"}' = $" + params.push(query[key]));
    }
  }
  for (const key of new Set(String(query.extras || '').split(','))) {
    if (rules.extras.includes(key)) conditions.push("(s.details::jsonb #> '{service_options,extras}') ? $" + params.push(key) + '::text');
  }
  return conditions;
}
module.exports = { validOptions, validateServiceOptions, optionsWhere };
