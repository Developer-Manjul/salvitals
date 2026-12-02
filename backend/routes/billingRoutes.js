const express = require("express");

const {
  getCurrentBilling,
  getPlans,
  getSubscriptionStatus,
} = require("../controllers/billingController");


const {
    getAutoPayStatus,
    createAutoPaySubscription,
    verifyAutoPayAuthorization,
} = require("../controllers/autoPayController");

const router = express.Router();

router.get("/current", getCurrentBilling);
router.get("/plans", getPlans);
router.get("/subscription-status", getSubscriptionStatus);

router.get("/autopay/status", getAutoPayStatus);
router.post("/autopay/subscribe", createAutoPaySubscription);

router.post(
    "/autopay/verify",
    verifyAutoPayAuthorization
);

module.exports = router;