const tradeUpService = require('../services/operations/tradeUpService');

const ctx = (req) => ({ now: req.app.locals.now() });
const ok = (res, data, status = 200) => res.status(status).json({ success: true, data });

function candidates(req, res) {
  ok(res, tradeUpService.getCandidates(ctx(req)));
}

function simulation(req, res) {
  ok(res, tradeUpService.simulate(req.validatedQuery.itemIds, { ...ctx(req), contractAt: req.validatedQuery.contractAt }));
}

function register(req, res) {
  ok(res, tradeUpService.register(req.body, ctx(req)), 201);
}

function list(req, res) {
  ok(res, tradeUpService.listContracts({ includeUndone: req.validatedQuery.includeUndone }));
}

module.exports = { candidates, simulation, register, list };
