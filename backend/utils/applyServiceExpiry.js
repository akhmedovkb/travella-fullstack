function applyServiceExpiry(body, incoming, details) {
  for (const fields of [body, incoming]) {
    for (const key of ['expiration', 'expiration_at', 'expire_at', 'valid_until']) {
      if (!Object.prototype.hasOwnProperty.call(fields || {}, key)) continue;
      const raw = fields[key];
      details.expiration = raw == null ? null : String(raw).trim() || null;
      for (const alias of ['expiration_at', 'expire_at', 'valid_until', 'expiration_ts']) delete details[alias];
      return details.expiration;
    }
  }
  return details.expiration ?? details.expiration_at ?? details.expire_at ?? details.valid_until;
}
module.exports = { applyServiceExpiry };
