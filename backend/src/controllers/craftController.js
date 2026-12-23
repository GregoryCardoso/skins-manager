'use strict';

const craftService = require('../services/crafts/craftService');
const craftPriceService = require('../services/crafts/craftPriceService');

const ok = (res, data) => res.json({ success: true, data });

function evaluate(req, res) {
  ok(res, craftService.evaluate(req.body.craft, { now: req.app.locals.now() }));
}

async function fetchPrices(req, res) {
  const { now, fetchFn, sleepFn } = req.app.locals;
  ok(res, await craftPriceService.fetchCraftPrices(req.body.craft, { now: now(), fetchFn, sleepFn }));
}

module.exports = { evaluate, fetchPrices };
