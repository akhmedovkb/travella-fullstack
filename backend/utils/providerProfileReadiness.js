const text = value => String(value || '').trim();
function values(value) {
  if (Array.isArray(value)) return value.map(text).filter(Boolean);
  if (typeof value !== 'string') return [];
  try { const parsed = JSON.parse(value); if (Array.isArray(parsed)) return values(parsed); } catch {}
  return value.replace(/^[{[]|[}\]]$/g, '').split(/[,;\n]/).map(v => v.replace(/^"|"$/g, '').trim()).filter(Boolean);
}
function providerProfileReadiness(profile = {}) {
  const checks = {
    name: Boolean(text(profile.name)),
    email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text(profile.email)),
    phone: text(profile.phone).replace(/\D/g, '').length >= 7,
    address: Boolean(text(profile.address)),
    location: values(profile.location).length > 0,
    languages: values(profile.languages).some(code => /^[a-z]{2}$/i.test(code)),
  };
  const missing = Object.keys(checks).filter(key => !checks[key]);
  return { ready: missing.length === 0, missing };
}
function createRequireServiceProfile(pool) {
  return async (req, res, next) => {
    if (!['POST', 'PUT', 'PATCH'].includes(req.method)) return next();
    try {
      const result = await pool.query('SELECT name,email,phone,address,location,languages,is_admin FROM providers WHERE id=$1', [req.user.id]);
      const profile = result.rows[0];
      if (!profile) return res.status(404).json({ code: 'provider_not_found' });
      if (profile.is_admin === true) return next();
      const readiness = providerProfileReadiness(profile);
      if (!readiness.ready) return res.status(409).json({ code: 'provider_profile_incomplete', message: 'Заполните профиль поставщика перед управлением услугами', ...readiness, profile_url: '/dashboard/profile' });
      return next();
    } catch (error) { return next(error); }
  };
}
module.exports = { providerProfileReadiness, createRequireServiceProfile };
