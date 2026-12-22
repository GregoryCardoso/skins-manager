const { Router } = require('express');
const controller = require('../controllers/openingController');
const v = require('../middlewares/openingValidators');
const { requireJsonForWrites } = require('../middlewares/validationHelpers');

// Aba "Abertura de caixas" (16.4, D423): só leitura. O registro e o desfazer continuam em `/api/items/:id/open` e `/api/operations/:id/undo`.
const router = Router();
router.use(requireJsonForWrites);

router.get('/containers', controller.containers);
router.get('/contents', v.validateContentsQuery, controller.contents);
router.get('/', v.validateListQuery, controller.list);

module.exports = router;
