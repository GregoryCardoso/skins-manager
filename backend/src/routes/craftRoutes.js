'use strict';

const { Router } = require('express');
const controller = require('../controllers/craftController');
const v = require('../middlewares/craftValidators');
const { requireJsonForWrites } = require('../middlewares/validationHelpers');

const router = Router();
router.use(requireJsonForWrites);

router.post('/evaluate', v.validateEvaluateBody, controller.evaluate);
router.post('/prices/fetch', v.validateFetchBody, controller.fetchPrices);

module.exports = router;
