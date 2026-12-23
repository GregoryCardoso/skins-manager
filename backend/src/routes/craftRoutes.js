'use strict';

const { Router } = require('express');
const controller = require('../controllers/craftController');
const v = require('../middlewares/craftValidators');
const validateIdParam = require('../middlewares/validateIdParam');
const { requireJsonForWrites } = require('../middlewares/validationHelpers');

const router = Router();
router.use(requireJsonForWrites);

router.post('/evaluate', v.validateEvaluateBody, controller.evaluate);
router.post('/prices/fetch', v.validateFetchBody, controller.fetchPrices);
router.get('/suggestions', v.validateSuggestionsQuery, controller.suggestions);

// Crafts salvos: as rotas com `:id` ficam por último.
router.get('/', controller.list);
router.post('/', v.validatePlanBody, controller.create);
router.get('/:id', validateIdParam, controller.get);
router.put('/:id', validateIdParam, v.validatePlanBody, controller.replace);
router.delete('/:id', validateIdParam, controller.remove);

module.exports = router;
