const openingService = require('../services/operations/openingService');

const ctx = (req) => ({ now: req.app.locals.now() });
const ok = (res, data) => res.status(200).json({ success: true, data });

function containers(req, res) {
  ok(res, openingService.listOpenables(ctx(req)));
}

function contents(req, res) {
  ok(res, openingService.getContents(req.validatedQuery.catalogId));
}

function list(req, res) {
  ok(res, openingService.listOpenings(req.validatedQuery, ctx(req)));
}

module.exports = { containers, contents, list };
