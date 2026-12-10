// backend/routes/geoRoutes.js
const express = require("express");
const router = express.Router();

const geo = require("../controllers/geoController");
const pool = require('../db');

router.get('/service-countries', async (_req,res,next) => {
  try { const result=await pool.query("SELECT DISTINCT country_code FROM airport_cities WHERE country_code ~ '^[A-Z]{2}$' ORDER BY country_code"); res.set('Cache-Control','public, max-age=3600').json(result.rows.map(row=>row.country_code)); }
  catch(error){next(error);}
});
router.get('/service-cities', async (req,res,next) => {
  const q=String(req.query.q||'').trim().slice(0,100);
  const country=String(req.query.country||'').toUpperCase();
  if(country&&!/^[A-Z]{2}$/.test(country))return res.status(400).json({error:'invalid_country'});
  const lang=['ru','en','uz'].includes(req.query.lang)?req.query.lang:'en';
  try { const result=await pool.query(`SELECT DISTINCT ON (lower(name_en),country_code) name_en AS value, COALESCE(NULLIF(name_${lang},''),name_en) AS label,country_code FROM airport_cities WHERE ($1='' OR country_code=$1) AND ($2='' OR concat_ws(' ',name_en,name_ru,name_uz,search_text) ILIKE $3) AND COALESCE(name_en,'')<>'' ORDER BY lower(name_en),country_code LIMIT 30`,[country,q,'%'+q+'%']);res.set('Cache-Control','public, max-age=300').json(result.rows); }
  catch(error){next(error);}
});

// публичный autocomplete (можно и без токена)
router.get("/airports", geo.searchAirports);
router.get("/airports/iata/:code", geo.getAirportByIata);

module.exports = router;
