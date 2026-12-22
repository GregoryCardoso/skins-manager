const { Router } = require('express');
const controller = require('../controllers/tradeUpController');
const v = require('../middlewares/tradeUpValidators');
const { requireJsonForWrites } = require('../middlewares/validationHelpers');

const router = Router();
router.use(requireJsonForWrites);

router.get('/candidates', controller.candidates);
router.get('/simulation', v.validateSimulationQuery, controller.simulation);
router.get('/', v.validateListQuery, controller.list);
router.post('/', v.validateRegisterBody, controller.register);

module.exports = router;
