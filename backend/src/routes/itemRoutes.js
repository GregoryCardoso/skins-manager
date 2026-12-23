const { Router } = require('express');
const controller = require('../controllers/itemController');
const operationController = require('../controllers/itemOperationController');
const validateIdParam = require('../middlewares/validateIdParam');
const v = require('../middlewares/itemValidators');
const operationValidators = require('../middlewares/operationValidators');

const { requireJsonForWrites } = require('../middlewares/validationHelpers');

const router = Router();
router.use(requireJsonForWrites);

router.get('/', v.validateItemQuery, controller.list);
router.get('/groups', v.validateGroupQuery, controller.groups); // antes de /:id
router.get('/stats', v.validateStatsQuery, controller.stats); // antes de /:id
router.get('/sales', v.validateSalesQuery, controller.sales); // antes de /:id
router.get('/sales-stats', v.validateSalesStatsQuery, controller.salesStats); // antes de /:id
router.post('/', v.validateCreateItemBody, controller.create);
router.post('/bulk/off-sale', v.validateBulkSaleStateBody, controller.bulkOffSale); // antes de /:id
router.post('/bulk/for-sale', v.validateBulkSaleStateBody, controller.bulkForSale); // antes de /:id
router.get('/:id', validateIdParam, controller.getById);
router.patch('/:id', validateIdParam, v.validateUpdateItemBody, controller.update);
router.delete('/:id', validateIdParam, controller.remove);
router.post('/:id/sell', validateIdParam, v.validateSellBody, controller.sell);
router.post('/:id/unsell', validateIdParam, v.validateUnsellBody, controller.unsell);
router.get('/:id/unsell-preview', validateIdParam, controller.unsellPreview);
router.post('/:id/off-sale', validateIdParam, v.validateSaleStateBody, controller.offSale);
router.post('/:id/for-sale', validateIdParam, v.validateSaleStateBody, controller.forSale);
// Aplicar do estoque e operações da unidade (10.3, D362).
router.get('/:id/apply-candidates', validateIdParam, operationController.candidates);
router.get('/:id/operations', validateIdParam, operationController.listForItem);
router.get('/:id/open-options', validateIdParam, operationController.openOptions);
router.post('/:id/open', validateIdParam, operationValidators.validateOpenBody, operationController.open);
// Converter em lembrança (Etapa 15, D397).
router.get('/:id/souvenir-options', validateIdParam, operationController.souvenirOptions);
router.post('/:id/convert-souvenir', validateIdParam, operationValidators.validateConvertSouvenirBody, operationController.convertSouvenir);
// Selar no Sticker Slab (Etapa 15, D406).
router.get('/:id/slab-seal-options', validateIdParam, operationController.slabSealOptions);
router.post('/:id/seal-slab', validateIdParam, operationValidators.validateSealSlabBody, operationController.sealSlab);
// Retirar do slab (16.5, D429).
router.get('/:id/slab-unseal-options', validateIdParam, operationController.slabUnsealOptions);
router.post('/:id/unseal-slab', validateIdParam, operationValidators.validateUnsealSlabBody, operationController.unsealSlab);
router.post('/:id/apply-component', validateIdParam, operationValidators.validateApplyBody, operationController.apply);
router.post(
  '/:id/components/:componentId/scrape-off', validateIdParam, operationValidators.validateComponentIdParam,
  operationValidators.validateScrapeBody, operationController.scrapeOff
);
// Separar o chaveiro ou o Sticker Slab da arma (10.7, D366).
router.get(
  '/:id/components/:componentId/detach-preview', validateIdParam, operationValidators.validateComponentIdParam,
  operationValidators.validateDetachPreviewQuery, operationController.detachPreview
);
router.post(
  '/:id/components/:componentId/detach', validateIdParam, operationValidators.validateComponentIdParam,
  operationValidators.validateDetachBody, operationController.detach
);

module.exports = router;
