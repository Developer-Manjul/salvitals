const express = require("express");

const {
    getLeads,
    getLead,
    createLead,
    updateLead,
    deleteLead,
    addLeadNote,
    updateLeadNote,
    addLeadFollowUp,
    updateLeadFollowUp,
    deleteLeadFollowUp,
} = require("../controllers/leadController");

const {
    saveFollowUpOutcome,
    getFollowUpHistory,
} = require("../controllers/followUpController");

const router = express.Router();

router.get("/", getLeads);

router.get("/:id", getLead);

router.post("/:id/notes", addLeadNote);

router.put("/:id/notes/:noteId", updateLeadNote);

router.post("/:id/follow-ups", addLeadFollowUp);

router.put(
    "/:id/follow-ups/:followUpId",
    updateLeadFollowUp
);

router.delete(
    "/:id/follow-ups/:followUpId",
    deleteLeadFollowUp
);

router.post(
    "/:id/follow-ups/:followUpId/outcome",
    saveFollowUpOutcome
);

router.get(
    "/:id/follow-ups/:followUpId/history",
    getFollowUpHistory
);

router.post("/", createLead);

router.put("/:id", updateLead);

router.delete("/:id", deleteLead);

module.exports = router;