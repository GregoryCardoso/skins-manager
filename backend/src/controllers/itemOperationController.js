const itemOperationService = require('../services/operations/itemOperationService');

const ctx = (req) => ({ now: req.app.locals.now() });
const ok = (res, data, status = 200) => res.status(status).json({ success: true, data });

function candidates(req, res) {
  ok(res, itemOperationService.candidates(req.params.id, ctx(req)));
}

function apply(req, res) {
  ok(res, itemOperationService.applyComponent(req.params.id, req.body, ctx(req)), 201);
}

function scrapeOff(req, res) {
  ok(res, itemOperationService.scrapeComponent(req.params.id, req.params.componentId, req.body, ctx(req)));
}

function detachPreview(req, res) {
  ok(res, itemOperationService.detachPreview(req.params.id, req.params.componentId, req.validatedQuery, ctx(req)));
}

function detach(req, res) {
  ok(res, itemOperationService.detachComponent(req.params.id, req.params.componentId, req.body, ctx(req)), 201);
}

function openOptions(req, res) {
  ok(res, itemOperationService.openOptions(req.params.id, ctx(req)));
}

function open(req, res) {
  ok(res, itemOperationService.openContainer(req.params.id, req.body, ctx(req)), 201);
}

function souvenirOptions(req, res) {
  ok(res, itemOperationService.souvenirOptions(req.params.id, ctx(req)));
}

function convertSouvenir(req, res) {
  ok(res, itemOperationService.convertToSouvenir(req.params.id, req.body, ctx(req)), 201);
}

function slabSealOptions(req, res) {
  ok(res, itemOperationService.slabSealOptions(req.params.id, ctx(req)));
}

function sealSlab(req, res) {
  ok(res, itemOperationService.sealSlab(req.params.id, req.body, ctx(req)), 201);
}

function slabUnsealOptions(req, res) {
  ok(res, itemOperationService.slabUnsealOptions(req.params.id, ctx(req)));
}

function unsealSlab(req, res) {
  ok(res, itemOperationService.unsealSlab(req.params.id, req.body, ctx(req)), 201);
}

function listForItem(req, res) {
  ok(res, itemOperationService.listForItem(req.params.id));
}

function undo(req, res) {
  ok(res, itemOperationService.undo(req.params.id, ctx(req)));
}

module.exports = { detachPreview, detach, souvenirOptions, convertSouvenir, slabSealOptions, sealSlab, slabUnsealOptions, unsealSlab, openOptions, open, candidates, apply, scrapeOff, listForItem, undo };
