'use strict';

const craftService = require('../services/crafts/craftService');
const craftPriceService = require('../services/crafts/craftPriceService');
const craftPlanService = require('../services/crafts/craftPlanService');
const craftSuggestionService = require('../services/crafts/craftSuggestionService');

const ok = (res, data) => res.json({ success: true, data });

function evaluate(req, res) {
  ok(res, craftService.evaluate(req.body.craft, { now: req.app.locals.now() }));
}

async function fetchPrices(req, res) {
  const { now, fetchFn, sleepFn } = req.app.locals;
  const options = { now: now(), fetchFn, sleepFn };
  const { craft, suggestions } = req.body;
  ok(res, craft
    ? await craftPriceService.fetchCraftPrices(craft, options)
    : await craftPriceService.fetchSuggestionPrices(suggestions, options));
}

function suggestions(req, res) {
  const includeHolding = req.query.includeHolding === 'true';
  ok(res, craftSuggestionService.suggest({ includeHolding, now: req.app.locals.now() }));
}

function list(req, res) {
  ok(res, craftPlanService.list({ now: req.app.locals.now() }));
}

function get(req, res) {
  ok(res, craftPlanService.get(req.params.id, { now: req.app.locals.now() }));
}

function create(req, res) {
  res.status(201);
  ok(res, craftPlanService.create(req.body, { now: req.app.locals.now() }));
}

function replace(req, res) {
  ok(res, craftPlanService.replace(req.params.id, req.body, { now: req.app.locals.now() }));
}

function remove(req, res) {
  ok(res, craftPlanService.remove(req.params.id));
}

module.exports = { evaluate, fetchPrices, suggestions, list, get, create, replace, remove };
