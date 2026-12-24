const express = require("express");
const controller = require("../controllers/crmDocumentController");

const router = express.Router();

router.get("/", controller.listDocuments);
router.post("/", controller.uploadDocument);
router.get("/:id/file", controller.downloadDocument);
router.delete("/:id", controller.deleteDocument);

module.exports = router;
