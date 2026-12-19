const crypto = require("crypto");
const jwt = require("jsonwebtoken");
const axios = require("axios");

const MetaIntegration = require("../models/MetaIntegration");
const MetaOAuthState = require("../models/MetaOAuthState");
const Lead = require("../models/Lead");

const { encrypt, decrypt } = require("../utils/encryption");

const meta = require("../services/metaService");

const { processNewLead } = require("../services/leadProcessingService");
const { updateLeadWhatsAppDeliveryStatus } = require("../services/leadWhatsAppService");
const {
    hasExplicitWhatsAppOptIn,
    isExplicitWhatsAppOptIn,
} = require("../utils/whatsappConsent");
const Invoice = require("../models/Invoice");

const MetaConversation = require("../models/MetaConversation");
const MetaMessage = require("../models/MetaMessage");
const WhatsAppIntegration = require("../models/WhatsAppIntegration");
const WhatsAppAutomationSettings = require("../models/WhatsAppAutomationSettings");

const PlatformWhatsAppConversation = require("../models/PlatformWhatsAppConversation");
const PlatformWhatsAppMessage = require("../models/PlatformWhatsAppMessage");
const { processIncomingWhatsApp } = require("../services/whatsappAutomationService");

const {
    getWorkspaceContext,
    hasPermission,
} = require("../utils/workspace");

function getUserId(req) {
    const authorization = req.headers.authorization || "";

    if (!authorization.startsWith("Bearer ")) {
        return null;
    }

    try {
        const decoded = jwt.verify(
            authorization.slice(7),
            process.env.JWT_SECRET
        );

        return (
            decoded.id ||
            decoded._id ||
            decoded.userId ||
            null
        );
    } catch {
        return null;
    }
}

function requireUser(req, res) {
    const userId = getUserId(req);

    if (!userId) {
        res.status(401).json({
            success: false,
            message: "Authentication required",
        });

        return null;
    }

    return userId;
}

function publicIntegration(integration) {
    if (!integration) {
        return null;
    }

    return {
        id: integration._id,
        pageId: integration.pageId,
        pageName: integration.pageName,
        instagramAccountId: integration.instagramAccountId,
        instagramUsername: integration.instagramUsername,
        instagramName: integration.instagramName,
        instagramProfilePicture:
            integration.instagramProfilePicture,

        facebook: {
            connected: Boolean(integration.isActive),
            pageId: integration.pageId,
            pageName: integration.pageName,
        },

        instagram: {
            connected: Boolean(integration.instagramAccountId),
            accountId: integration.instagramAccountId,
            username: integration.instagramUsername,
            name: integration.instagramName,
            profilePicture:
                integration.instagramProfilePicture,
        },

        businessId: integration.businessId,
        businessName: integration.businessName,
        isActive: integration.isActive,
        connectedAt: integration.connectedAt,
        updatedAt: integration.updatedAt,
    };
}

function applyInstagramDetails(integration, details) {
    const instagram =
        details?.instagram_business_account ||
        details?.instagramBusinessAccount;

    integration.instagramAccountId =
        instagram?.id || "";

    integration.instagramUsername =
        instagram?.username || "";

    integration.instagramName =
        instagram?.name || "";

    integration.instagramProfilePicture =
        instagram?.profile_picture_url || "";
}

function cleanMetaServiceName(name) {
    return String(name || "").trim();
}

function getIndiaDateStart(daysAgo = 0) {
    const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Kolkata",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
    }).formatToParts(new Date());

    const year = Number(
        parts.find((item) => item.type === "year")?.value
    );

    const month = Number(
        parts.find((item) => item.type === "month")?.value
    );

    const day = Number(
        parts.find((item) => item.type === "day")?.value
    );

    return new Date(
        Date.UTC(
            year,
            month - 1,
            day,
            0,
            0,
            0
        ) -
            330 * 60 * 1000 -
            daysAgo * 24 * 60 * 60 * 1000
    );
}

function getAllowedMetaLeadStart() {
    return getIndiaDateStart(1);
}

async function getMetaCampaignName(
    campaignId,
    adId,
    accessToken
) {
    let resolvedCampaignId =
        String(campaignId || "").trim();

    let campaignName = "";
    let adName = "";

    const resolvedAdId =
        String(adId || "").trim();

    const graphVersion =
        process.env.META_GRAPH_VERSION ||
        process.env.META_GRAPH_API_VERSION ||
        "v25.0";
    const errors = [];

    if (
        resolvedCampaignId &&
        accessToken
    ) {
        try {
            const response =
                await axios.get(
                    `https://graph.facebook.com/${graphVersion}/${encodeURIComponent(
                        resolvedCampaignId
                    )}`,
                    {
                        params: {
                            fields: "id,name",
                            access_token:
                                accessToken,
                        },
                        timeout: 10000,
                    }
                );

            campaignName =
                String(
                    response.data?.name || ""
                ).trim();
        } catch (error) {
            errors.push({
                operation: "campaign_name",
                error: metaGraphErrorDetails(error),
            });
        }
    }

    if (
        resolvedAdId &&
        accessToken &&
        !campaignName
    ) {
        try {
            const response =
                await axios.get(
                    `https://graph.facebook.com/${graphVersion}/${encodeURIComponent(
                        resolvedAdId
                    )}`,
                    {
                        params: {
                            fields:
                                "id,name,campaign{id,name}",
                            access_token:
                                accessToken,
                        },
                        timeout: 10000,
                    }
                );

            adName =
                String(
                    response.data?.name || ""
                ).trim();

            const adCampaignId =
                String(
                    response.data?.campaign?.id ||
                        ""
                ).trim();

            const adCampaignName =
                String(
                    response.data?.campaign?.name ||
                        ""
                ).trim();

            if (
                !resolvedCampaignId &&
                adCampaignId
            ) {
                resolvedCampaignId =
                    adCampaignId;
            }

            if (
                !campaignName &&
                adCampaignName
            ) {
                campaignName =
                    adCampaignName;
            }
        } catch (error) {
            errors.push({
                operation: "ad_campaign_details",
                error: metaGraphErrorDetails(error),
            });
        }
    }

    if (
        !campaignName &&
        adName
    ) {
        campaignName = adName;
    }

    return {
        campaignId:
            resolvedCampaignId,

        campaignName:
            campaignName || "",

        serviceName:
            cleanMetaServiceName(
                campaignName
            ),

        adName:
            adName || "",

        errors,
    };
}

function metaGraphErrorDetails(error) {
    const graphError =
        error?.metaError ||
        error?.response?.data?.error ||
        null;

    return {
        message:
            graphError?.message ||
            error?.message ||
            "Unknown Meta Graph API error",
        ...(graphError ? { graphError } : {}),
        ...(error?.status || error?.response?.status
            ? {
                  status:
                      error.status ||
                      error.response.status,
              }
            : {}),
    };
}

exports.connect = async (req, res) => {
    const userId =
        requireUser(req, res);

    if (!userId) {
        return;
    }

    if (
        !meta.isConfigured() ||
        !process.env.META_TOKEN_ENCRYPTION_KEY
    ) {
        return res.status(503).json({
            success: false,
            configured: false,
            message:
                "Meta integration is not configured yet.",
        });
    }

    try {
        const state =
            crypto
                .randomBytes(32)
                .toString("hex");

        await MetaOAuthState.create({
            state,
            userId,
            expiresAt:
                new Date(
                    Date.now() +
                        10 * 60 * 1000
                ),
        });

        const authorizationUrl =
            meta.getAuthorizationUrl(
                state
            );

        if (
            String(
                req.headers.accept || ""
            ).includes(
                "application/json"
            )
        ) {
            return res.json({
                success: true,
                authorizationUrl,
            });
        }

        return res.redirect(
            authorizationUrl
        );
    } catch (error) {
        console.error(
            "META CONNECT ERROR:",
            error.message
        );

        return res.status(500).json({
            success: false,
            message:
                "Unable to start Meta connection",
        });
    }
};


exports.callback = async (req, res) => {
    const frontend = (
        process.env.FRONTEND_URL ||
        "http://localhost:5173"
    ).replace(/\/$/, "");

    let stateRecord;

    try {
        // 1. Find valid OAuth state
        stateRecord = await MetaOAuthState.findOne({
            state: req.query.state,
            expiresAt: {
                $gt: new Date(),
            },
        }).maxTimeMS(10000);

        if (!stateRecord) {
            return res.redirect(
                `${frontend}/dashboard?metaError=Invalid%20or%20expired%20Meta%20authorization`
            );
        }

        // 2. Handle user cancellation
        if (req.query.error) {
            await MetaOAuthState.deleteOne({
                _id: stateRecord._id,
            });

            return res.redirect(
                `${frontend}/dashboard?metaError=Meta%20authorization%20was%20cancelled`
            );
        }

        if (!req.query.code) {
            await MetaOAuthState.deleteOne({
                _id: stateRecord._id,
            });

            return res.redirect(
                `${frontend}/dashboard?metaError=Meta%20authorization%20code%20missing`
            );
        }

        // 3. Atomically lock state to prevent duplicate callbacks
        const lockedState = await MetaOAuthState.findOneAndUpdate(
            {
                _id: stateRecord._id,
                codeUsed: { $ne: true },
            },
            {
                $set: {
                    codeUsed: true,
                },
            },
            {
                new: true,
            }
        );

        if (!lockedState) {
            return res.redirect(
                `${frontend}/dashboard?metaError=Authorization%20already%20processed`
            );
        }

        stateRecord = lockedState;

        // 4. Exchange OAuth code for access token
        console.log("META CALLBACK: Starting token exchange");

        const tokenData = await Promise.race([
            meta.exchangeCodeForToken(req.query.code),
            new Promise((_, reject) =>
                setTimeout(
                    () => reject(
                        new Error("Meta token exchange timeout")
                    ),
                    15000
                )
            ),
        ]);

        if (!tokenData?.access_token) {
            throw new Error(
                "Meta did not return an access token"
            );
        }

        console.log("META CALLBACK: Token received");

        // 5. Fetch Facebook Pages
        console.log("META CALLBACK: Fetching Facebook pages");

        const pages = await Promise.race([
            meta.getPages(tokenData.access_token),
            new Promise((_, reject) =>
                setTimeout(
                    () => reject(
                        new Error("Meta pages fetch timeout")
                    ),
                    45000
                )
            ),
        ]);

        const pageList = pages?.data || [];

        console.log(
            "META CALLBACK: Pages fetched:",
            pageList.length
        );

        // 6. Save encrypted user token
        stateRecord.accessTokenEncrypted = encrypt(
            tokenData.access_token
        );

        stateRecord.tokenExpiresAt =
            tokenData.expires_in
                ? new Date(
                    Date.now() +
                    Number(tokenData.expires_in) * 1000
                )
                : null;

        // 7. Save Facebook Pages and Instagram details
        stateRecord.pages = pageList.map((page) => ({
            id: page.id,
            name: page.name || "",

            accessToken: encrypt(
                page.access_token ||
                tokenData.access_token
            ),

            instagramAccountId:
                page.instagram_business_account?.id || "",

            instagramUsername:
                page.instagram_business_account?.username || "",

            instagramName:
                page.instagram_business_account?.name || "",

            instagramProfilePicture:
                page.instagram_business_account?.profile_picture_url || "",

            businessId:
                page.business?.id || "",

            businessName:
                page.business?.name || "",
        }));

        await stateRecord.save();

        console.log(
            "META CALLBACK SAVED PAGES:",
            stateRecord.pages.map((page) => ({
                id: page.id,
                name: page.name,
                hasEncryptedPageToken: Boolean(page.accessToken),
                hasInstagram: Boolean(page.instagramAccountId),
            }))
        );

        // 8. Redirect to page selection
        return res.redirect(
            `${frontend}/dashboard?tab=settings&section=integrations&metaSelectPage=true`
        );

    } catch (error) {
        console.error(
            "META CALLBACK ERROR:",
            error.response?.data ||
            error.metaError ||
            error.message
        );

        if (stateRecord?._id) {
            await MetaOAuthState.deleteOne({
                _id: stateRecord._id,
            }).catch((deleteError) => {
                console.error(
                    "META CALLBACK STATE DELETE ERROR:",
                    deleteError.message
                );
            });
        }

        return res.redirect(
            `${frontend}/dashboard?tab=settings&section=integrations&metaError=Unable%20to%20load%20Meta%20Pages`
        );
    }
};


exports.status = async (
    req,
    res
) => {
    const userId =
        requireUser(req, res);

    if (!userId) {
        return;
    }

    try {
        const integrations =
            await MetaIntegration.find({
                userId,
                isActive: true,
            }).sort({
                updatedAt: -1,
            });

        for (
            const integration
            of integrations
        ) {
            if (
                !integration
                    .instagramAccountId
            ) {
                try {
                    const details =
                        await meta.getPageDetails(
                            integration.pageId,
                            decrypt(
                                integration
                                    .accessTokenEncrypted
                            )
                        );

                    applyInstagramDetails(
                        integration,
                        details
                    );

                    await integration.save();
                } catch (error) {
                    console.error(
                        "META INSTAGRAM DETECTION ERROR:",
                        integration.pageId,
                        error.message
                    );
                }
            }
        }

        const publicIntegrations =
            integrations.map(
                publicIntegration
            );

        return res.json({
            configured:
                meta.isConfigured() &&
                Boolean(
                    process.env
                        .META_TOKEN_ENCRYPTION_KEY
                ),

            connected:
                integrations.length > 0,

            integrations:
                publicIntegrations,

            integration:
                publicIntegrations[0] ||
                null,
        });
    } catch (error) {
        console.error(
            "META STATUS ERROR:",
            error.message
        );

        return res.status(500).json({
            success: false,
            message:
                "Unable to load Meta connections",
        });
    }
};

exports.pages = async (
    req,
    res
) => {
    const userId =
        requireUser(req, res);

    if (!userId) {
        return;
    }

    const state =
        await MetaOAuthState.findOne({
            userId,
            expiresAt: {
                $gt: new Date(),
            },
        }).sort({
            createdAt: -1,
        });

    return res.json({
        success: true,

        pages: (
            state?.pages || []
        ).map(
            ({
                accessToken,
                ...page
            }) => page
        ),
    });
};


exports.selectPage = async (req, res) => {
    const userId = requireUser(req, res);

    if (!userId) {
        return;
    }

    try {
        const state = await MetaOAuthState.findOne({
            userId,
            expiresAt: {
                $gt: new Date(),
            },
        }).sort({
            createdAt: -1,
        });

        const requestedPageId = String(
            req.body?.pageId || ""
        );

        const page = state?.pages?.find(
            (item) =>
                String(item.id) === requestedPageId
        );

        if (!state || !page) {
            return res.status(404).json({
                success: false,
                message:
                    "Meta Page selection expired or unavailable",
            });
        }

        const pageAccessToken = decrypt(
            page.accessToken
        );

        let pageDetails = null;

        try {
            pageDetails = await meta.getPageDetails(
                page.id,
                pageAccessToken
            );
        } catch (error) {
            console.error(
                "META INSTAGRAM DETECTION ERROR:",
                error.metaError || error.message
            );
        }

        // 1. Subscribe to Lead Ads webhooks
        try {
            const subscription =
                await meta.subscribePageToLeadgen(
                    page.id,
                    pageAccessToken
                );

            console.log(
                "META LEADGEN SUBSCRIPTION SUCCESS:",
                page.id,
                subscription
            );
        } catch (subscriptionError) {
            console.error(
                "META LEADGEN SUBSCRIPTION ERROR:",
                subscriptionError.metaError ||
                    subscriptionError.message
            );

            return res.status(409).json({
                success: false,
                message:
                    "Meta Page connected, but Lead Ads webhook subscription failed.",
                details:
                    subscriptionError.metaError ||
                    subscriptionError.message,
            });
        }

        // 2. Subscribe to Instagram messaging webhooks
        if (page.instagramAccountId) {
            try {
                const messageSubscription =
                    await meta.subscribePageToMessages(
                        page.id,
                        pageAccessToken
                    );

                console.log(
                    "META MESSAGES SUBSCRIPTION SUCCESS:",
                    page.id,
                    messageSubscription
                );
            } catch (messageSubscriptionError) {
                // Keep the existing Page connection working
                // even if messaging subscription fails.
                console.error(
                    "META MESSAGES SUBSCRIPTION ERROR:",
                    messageSubscriptionError.metaError ||
                        messageSubscriptionError.message
                );
            }
        }

        // 3. Save the Meta integration
        const integration =
            await MetaIntegration.findOneAndUpdate(
                {
                    userId,
                    pageId: page.id,
                },
                {
                    userId,
                    pageId: page.id,
                    pageName: page.name,

                    instagramAccountId:
                        page.instagramAccountId,

                    instagramUsername:
                        page.instagramUsername,

                    instagramName:
                        page.instagramName,

                    instagramProfilePicture:
                        page.instagramProfilePicture,

                    businessId:
                        page.businessId,

                    businessName:
                        page.businessName,

                    accessTokenEncrypted:
                        page.accessToken,

                    tokenExpiresAt:
                        state.tokenExpiresAt,

                    isActive: true,
                    connectedAt: new Date(),
                },
                {
                    upsert: true,
                    new: true,
                    setDefaultsOnInsert: true,
                }
            );

        if (pageDetails) {
            applyInstagramDetails(
                integration,
                pageDetails
            );

            await integration.save();
        }

        await MetaOAuthState.deleteOne({
            _id: state._id,
        });

        return res.json({
            success: true,
            integration: publicIntegration(
                integration
            ),
        });
    } catch (error) {
        console.error(
            "META PAGE SELECT ERROR:",
            error.response?.data || error.message
        );

        return res.status(500).json({
            success: false,
            message: "Unable to connect Meta Page",
        });
    }
};


exports.disconnect = async (
    req,
    res
) => {
    const userId =
        requireUser(req, res);

    if (!userId) {
        return;
    }

    try {
        const requestedPageId =
            String(
                req.body?.pageId ||
                    req.query?.pageId ||
                    ""
            ).trim();

        let integration = null;

        if (requestedPageId) {
            integration =
                await MetaIntegration.findOne({
                    userId,
                    pageId:
                        requestedPageId,
                    isActive: true,
                });
        } else {
            integration =
                await MetaIntegration.findOne({
                    userId,
                    isActive: true,
                }).sort({
                    updatedAt: -1,
                });
        }

        if (!integration) {
            return res.status(404).json({
                success: false,
                message:
                    "Meta connection not found",
            });
        }

        integration.isActive = false;

        await integration.save();

        return res.json({
            success: true,
            message:
                "Meta connection disconnected",
            pageId:
                integration.pageId,
        });
    } catch (error) {
        console.error(
            "META DISCONNECT ERROR:",
            error.message
        );

        return res.status(500).json({
            success: false,
            message:
                "Unable to disconnect Meta connection",
        });
    }
};

exports.refresh = async (
    req,
    res
) => {
    const userId =
        requireUser(req, res);

    if (!userId) {
        return;
    }

    try {
        const requestedPageId =
            String(
                req.body?.pageId ||
                    req.query?.pageId ||
                    ""
            ).trim();

        let integration = null;

        if (requestedPageId) {
            integration =
                await MetaIntegration.findOne({
                    userId,
                    pageId:
                        requestedPageId,
                    isActive: true,
                });
        } else {
            integration =
                await MetaIntegration.findOne({
                    userId,
                    isActive: true,
                }).sort({
                    updatedAt: -1,
                });
        }

        if (!integration) {
            return res.status(404).json({
                success: false,
                message:
                    "Meta connection not found",
            });
        }

        const details =
            await meta.refreshConnection(
                integration,
                decrypt(
                    integration
                        .accessTokenEncrypted
                )
            );

        integration.pageName =
            details.name ||
            integration.pageName;

        applyInstagramDetails(
            integration,
            details
        );

        await integration.save();

        return res.json({
            success: true,
            integration:
                publicIntegration(
                    integration
                ),
        });
    } catch (error) {
        console.error(
            "META REFRESH ERROR:",
            error.message
        );

        return res.status(409).json({
            success: false,
            message:
                "Meta connection needs to be reconnected.",
        });
    }
};

exports.verifyWebhook = (
    req,
    res
) => {
    if (
        req.query["hub.verify_token"] !==
        process.env
            .META_WEBHOOK_VERIFY_TOKEN
    ) {
        return res.sendStatus(403);
    }

    return res
        .status(200)
        .send(
            req.query["hub.challenge"]
        );
};

function fieldMap(fieldData = []) {
    return (Array.isArray(fieldData) ? fieldData : []).reduce(
        (result, field) => {
            const key =
                String(
                    field?.name || ""
                )
                    .toLowerCase()
                    .replace(
                        /[^a-z0-9]/g,
                        "_"
                    );

            result[key] = String(
                field?.values?.[0] || ""
            ).trim();

            return result;
        },
        {}
    );
}

function detectMetaLeadSource(
    value = {},
    req,
    metaLead = {}
) {
    const platform =
        String(
            metaLead?.platform ||
                value?.platform ||
                ""
        )
            .trim()
            .toLowerCase();

    if (
        platform === "ig" ||
        platform === "instagram"
    ) {
        return "Instagram";
    }

    if (
        platform === "fb" ||
        platform === "facebook"
    ) {
        return "Facebook";
    }

    if (
        value?.instagram_account_id ||
        value?.instagram_account?.id ||
        String(
            value?.source || ""
        ).toLowerCase() ===
            "instagram" ||
        req.body?.object ===
            "instagram"
    ) {
        return "Instagram";
    }

    return "Facebook";
}

exports.receiveWebhook = async (req, res) => {
    res.status(200).send("EVENT_RECEIVED");

    console.log("META WEBHOOK RECEIVED:", JSON.stringify({
        object: req.body?.object,
        entries: (req.body?.entry || []).map(entry => ({
            id: entry.id,
            messagingCount: entry.messaging?.length || 0,
            changes: (entry.changes || []).map(change => ({
                field: change.field,
                hasMessage: !!change.value?.message,
                hasSender: !!change.value?.sender,
                hasRecipient: !!change.value?.recipient
            }))
        }))
    }));

    try {
        const webhookObject = String(req.body?.object || "");
        if (webhookObject === "whatsapp_business_account") {
            console.log("========================================");
            console.log("WHATSAPP WEBHOOK RECEIVED");

            for (const entry of req.body?.entry || []) {
                for (const change of entry.changes || []) {
                    const value = change.value || {};

                    if (change.field !== "messages") {
                        continue;
                    }

                    const incomingMessages = Array.isArray(value.messages) ? value.messages : [];
                    const phoneNumberId = String(value.metadata?.phone_number_id || "").trim();
                    // ==========================================
                    // SALEVITALS OFFICIAL WHATSAPP IDENTIFICATION
                    // ==========================================

                    const entryWabaId = String(entry.id || "").trim();
                    const configuredWabaId = String(
                        process.env.WHATSAPP_BUSINESS_ACCOUNT_ID || ""
                    ).trim();

                    const configuredPhoneId = String(
                        process.env.WHATSAPP_PHONE_NUMBER_ID || ""
                    ).trim();

                    const isPhoneMatched = phoneNumberId === configuredPhoneId;
                    const isWabaMatched = entryWabaId === configuredWabaId;

                    const isPlatformWhatsApp = isPhoneMatched && isWabaMatched;

                    console.log("PLATFORM WHATSAPP CHECK:", {
                        isPlatformWhatsApp,
                        phoneNumberMatched: isPhoneMatched,
                        businessAccountMatched: isWabaMatched,
                        entryWabaId,
                        configuredWabaId,
                        entryWabaLength: entryWabaId.length,
                        configuredWabaLength: configuredWabaId.length,
                        incomingMessageCount: incomingMessages.length,
                    });
                    // ==========================================
                    // SALEVITALS OFFICIAL WHATSAPP INBOX
                    // ==========================================
                    if (isPlatformWhatsApp && incomingMessages.length) {
                        for (const waMessage of incomingMessages) {
                            const senderId = String(waMessage.from || "").trim();
                            const messageId = String(waMessage.id || "").trim();

                            if (!senderId || !messageId) continue;

                            const contact = (value.contacts || []).find(
                                item => String(item.wa_id) === senderId
                            );

                            const participantName = String(
                                contact?.profile?.name || senderId
                            );

                            const messageType = String(waMessage.type || "other");

                            let text = "";
                            let attachments = [];

                            if (messageType === "text") {
                                text = String(waMessage.text?.body || "").trim();
                            } else if (
                                ["image", "video", "audio", "document", "sticker"].includes(messageType)
                            ) {
                                const media = waMessage[messageType] || {};

                                attachments = [{
                                    type: messageType === "document" ? "file" : messageType,
                                    url: "",
                                    name: String(media.filename || media.id || ""),
                                    mediaId: String(media.id || ""),
                                }];

                                text = String(media.caption || "");
                            }

                            if (!text && !attachments.length) {
                                text = `[${messageType} message]`;
                            }

                            const sentAt = waMessage.timestamp
                                ? new Date(Number(waMessage.timestamp) * 1000)
                                : new Date();

                            const conversation =
                                await PlatformWhatsAppConversation.findOneAndUpdate(
                                    { externalConversationId: senderId },
                                    {
                                        $set: {
                                            participantId: senderId,
                                            participantName,
                                            lastMessageText: text || "Attachment",
                                            lastMessageAt: sentAt,
                                            lastMessageDirection: "inbound",
                                        },
                                        $setOnInsert: {
                                            externalConversationId: senderId,
                                            status: "open",
                                        },
                                        $inc: { unreadCount: 1 },
                                    },
                                    {
                                        new: true,
                                        upsert: true,
                                        setDefaultsOnInsert: true,
                                    }
                                );

                            const messageResult =
                                await PlatformWhatsAppMessage.updateOne(
                                    { externalMessageId: messageId },
                                    {
                                        $setOnInsert: {
                                            conversationId: conversation._id,
                                            externalMessageId: messageId,
                                            senderId,
                                            recipientId: phoneNumberId,
                                            direction: "inbound",
                                            messageType,
                                            text,
                                            attachments,
                                            sentAt,
                                            deliveryStatus: "received",
                                            rawEvent: waMessage,
                                        },
                                    },
                                    { upsert: true }
                                );

                            if (messageResult.upsertedCount === 1) {
                                console.log("SALE VITALS OFFICIAL WHATSAPP MESSAGE SAVED:", {
                                    senderId,
                                    messageId,
                                    conversationId: String(conversation._id),
                                });
                            }
                        }
                    }


                   if (incomingMessages.length && phoneNumberId && !isPlatformWhatsApp) {
                        const integration = await WhatsAppIntegration.findOne({
                            phoneNumberId: phoneNumberId,
                            whatsappBusinessAccountId: String(entry.id || ""),
                            isActive: true,
                        });

                        if (!integration) {
                            console.log("WHATSAPP INTEGRATION NOT FOUND:", {
                                phoneNumberId,
                                businessAccountId: entry.id,
                            });
                        } else {
                            for (const waMessage of incomingMessages) {
                                const senderId = String(waMessage.from || "").trim();
                                const messageId = String(waMessage.id || "").trim();

                                if (!senderId || !messageId) continue;

                                const contact = (value.contacts || []).find(
                                    item => String(item.wa_id) === senderId
                                );

                                const participantName = String(contact?.profile?.name || "").trim();
                                const messageType = String(waMessage.type || "other");

                                let text = "";
                                let attachments = [];

                                if (messageType === "text") {
                                    text = String(waMessage.text?.body || "").trim();
                                } else if (["image", "video", "audio", "document", "sticker"].includes(messageType)) {
                                    const media = waMessage[messageType] || {};
                                    attachments = [{
                                        type: messageType === "document" ? "file" : messageType,
                                        url: "",
                                        name: String(media.filename || media.id || ""),
                                    }];
                                    text = String(media.caption || "");
                                }

                                if (!text && !attachments.length) {
                                    text = `[${messageType} message]`;
                                }

                                const sentAt = waMessage.timestamp
                                    ? new Date(Number(waMessage.timestamp) * 1000)
                                    : new Date();

                                const conversation = await MetaConversation.findOneAndUpdate(
                                    {
                                        userId: integration.userId,
                                        platform: "whatsapp",
                                        pageId: phoneNumberId,
                                        externalConversationId: senderId,
                                    },
                                    {
                                        $set: {
                                            participantId: senderId,
                                            participantName,
                                            lastMessageText: text || "Attachment",
                                            lastMessageAt: sentAt,
                                            lastMessageDirection: "inbound",
                                        },
                                        $setOnInsert: {
                                            userId: integration.userId,
                                            platform: "whatsapp",
                                            pageId: phoneNumberId,
                                            externalConversationId: senderId,
                                            status: "open",
                                        },
                                        $inc: { unreadCount: 1 },
                                    },
                                    { new: true, upsert: true, setDefaultsOnInsert: true }
                                );

                                const messageResult = await MetaMessage.updateOne(
                                    {
                                        userId: integration.userId,
                                        externalMessageId: messageId,
                                    },
                                    {
                                        $setOnInsert: {
                                            userId: integration.userId,
                                            conversationId: conversation._id,
                                            platform: "whatsapp",
                                            externalMessageId: messageId,
                                            senderId,
                                            recipientId: phoneNumberId,
                                            direction: "inbound",
                                            messageType: ["text", "image", "video", "audio", "sticker"].includes(messageType)
                                                ? messageType
                                                : "file",
                                            text,
                                            attachments,
                                            sentAt,
                                            deliveryStatus: "received",
                                            rawEvent: waMessage,
                                        },
                                    },
                                    { upsert: true }
                                );

                                if (messageResult.upsertedCount === 1 || messageResult.upsertedId) {
                                    console.log("WHATSAPP INBOX MESSAGE SAVED:", {
                                        userId: String(integration.userId),
                                        phoneNumberId,
                                        senderId,
                                        messageId,
                                    });

                                    try {
                                        await processIncomingWhatsApp({
                                            integration,
                                            conversation,
                                            inboundText: text,
                                            inboundMessageId: messageId,
                                            accessToken: decrypt(integration.accessTokenEncrypted),
                                        });
                                    } catch (automationError) {
                                        console.error(
                                            "WHATSAPP AI AUTOMATION ERROR:",
                                            automationError.message
                                        );
                                    }
                                }
                            }
                        }
                    }

                    // WHATSAPP MESSAGE STATUS
                    const statuses = Array.isArray(value.statuses) ? value.statuses : [];
                    
                    for (const statusData of statuses) {
                        const messageId = String(statusData?.id || "").trim();
                        const status = String(statusData?.status || "").trim();

                        if (!messageId) continue;

                        await PlatformWhatsAppMessage.updateOne(
                            { externalMessageId: messageId },
                            {
                                $set: {
                                    deliveryStatus: status,
                                },
                            }
                        );

                        console.log("PLATFORM WHATSAPP STATUS UPDATED:", {
                            messageId,
                            status,
                        });
                    }

                    if (!statuses.length) continue;

                    for (const statusData of statuses) {
                        const messageId = String(statusData?.id || "").trim();
                        const status = String(statusData?.status || "").trim().toLowerCase();
                        const recipientId = String(statusData?.recipient_id || "").trim();

                        console.log("WHATSAPP MESSAGE STATUS:", status);

                        if (status === "failed" && Array.isArray(statusData?.errors)) {
                            for (const errorItem of statusData.errors) {
                                console.error("WHATSAPP DELIVERY FAILED");
                                console.error("Error Code:", errorItem?.code || "");
                                console.error("Error Message:", errorItem?.message || "");
                            }
                        }

                        if (!messageId) continue;

                        await updateLeadWhatsAppDeliveryStatus({
                            phoneNumberId,
                            messageId,
                            status,
                            errors: statusData?.errors,
                        });

                        const invoice = await Invoice.findOne({ whatsappMessageId: messageId });
                        if (!invoice) continue;

                        if (status === "failed") {
                            console.error("WHATSAPP INVOICE DELIVERY FAILED:", invoice.invoiceNumber);
                        }
                    }
                }
            }
            console.log("WHATSAPP WEBHOOK PROCESSING COMPLETE");
            console.log("========================================");
            return;
        }

        // ==========================================
        // FACEBOOK / INSTAGRAM MESSAGING WEBHOOK
        // ==========================================
        if (webhookObject === "page" || webhookObject === "instagram") {
            for (const entry of req.body?.entry || []) {
                const isInstagram = webhookObject === "instagram";
                const accountId = String(entry.id || "").trim();

                const events = [...(Array.isArray(entry.messaging) ? entry.messaging : [])];

                for (const change of entry.changes || []) {
                    if (change.field !== "messages" || !change.value?.message) {
                        continue;
                    }
                    events.push({
                        sender: change.value.sender,
                        recipient: change.value.recipient,
                        timestamp: change.value.timestamp,
                        message: change.value.message,
                    });
                }

                if (!events.length) continue;

                if (!accountId || accountId === "0") {
                    console.log("META SAMPLE/INVALID ACCOUNT EVENT IGNORED:", webhookObject, accountId);
                    continue;
                }

                const integrations = await MetaIntegration.find({
                    isActive: true,
                    ...(isInstagram ? { instagramAccountId: accountId } : { pageId: accountId }),
                });

                if (integrations.length !== 1) {
                    continue;
                }

                const integration = integrations[0];

                for (const event of events) {
                    const message = event.message || {};

                    if (!message.mid) continue;

                    const isEcho = message.is_echo === true;
                    
                    const senderId = String((isEcho ? event.recipient?.id : event.sender?.id) || "").trim();
                    const recipientId = String((isEcho ? event.sender?.id : event.recipient?.id) || "").trim();

                    if (!senderId || !recipientId) continue;

                    const direction = isEcho ? "outbound" : "inbound";
                    const participantId = isEcho ? recipientId : senderId;
                    const text = String(message.text || "").trim();

                    const attachments = (Array.isArray(message.attachments) ? message.attachments : []).map((attachment) => ({
                        type: String(attachment.type || "file"),
                        url: String(attachment.payload?.url || ""),
                        name: "",
                    }));

                    if (!text && !attachments.length) continue;

                    const messageType = text ? "text"
                        : attachments[0]?.type === "image" ? "image"
                        : attachments[0]?.type === "video" ? "video"
                        : attachments[0]?.type === "audio" ? "audio"
                        : "file";

                    const sentAt = event.timestamp ? new Date(Number(event.timestamp)) : new Date();

                    const conversation = await MetaConversation.findOneAndUpdate(
                        {
                            userId: integration.userId,
                            platform: isInstagram ? "instagram" : "facebook",
                            pageId: integration.pageId,
                            externalConversationId: participantId,
                        },
                        {
                            $set: { participantId: participantId },
                            $setOnInsert: {
                                userId: integration.userId,
                                platform: isInstagram ? "instagram" : "facebook",
                                pageId: integration.pageId,
                                externalConversationId: participantId,
                                status: "open",
                            },
                        },
                        { new: true, upsert: true, setDefaultsOnInsert: true }
                    );

                    // Fetch customer name and profile picture
                    if (!conversation.participantName || conversation.participantName === "Instagram/Facebook user" || !conversation.participantProfilePicture) {
                        try {
                            const profile = await meta.getMessagingParticipantProfile({
                                platform: isInstagram ? "instagram" : "facebook",
                                participantId,
                                pageAccessToken: decrypt(integration.accessTokenEncrypted),
                            });
                            
                            if (profile) {
                                if (profile.name) conversation.participantName = profile.name;
                                if (profile.picture) conversation.participantProfilePicture = profile.picture;
                                await conversation.save();
                            }
                        } catch (profileError) {
                            console.error("META CONTACT PROFILE ERROR:", profileError.metaError || profileError.message);
                        }
                    }

                    try {
                        const messageResult = await MetaMessage.updateOne(
                            {
                                userId: integration.userId,
                                externalMessageId: String(message.mid),
                            },
                            {
                                $setOnInsert: {
                                    userId: integration.userId,
                                    conversationId: conversation._id,
                                    platform: isInstagram ? "instagram" : "facebook",
                                    externalMessageId: String(message.mid),
                                    senderId,
                                    recipientId,
                                    direction,
                                    messageType,
                                    text,
                                    attachments,
                                    sentAt,
                                    deliveryStatus: direction === "inbound" ? "received" : "sent",
                                },
                            },
                            { upsert: true }
                        );

                        const isNewMessage = messageResult.upsertedCount === 1 || Boolean(messageResult.upsertedId);

                        if (isNewMessage) {
                            await MetaConversation.updateOne(
                                { _id: conversation._id },
                                {
                                    $set: {
                                        instagramAccountId: integration.instagramAccountId || "",
                                        participantId,
                                        lastMessageText: text || (attachments.length ? "Attachment" : ""),
                                        lastMessageAt: sentAt,
                                        lastMessageDirection: direction,
                                    },
                                    ...(direction === "inbound" ? { $inc: { unreadCount: 1 } } : {}),
                                }
                            );
                        }
                    } catch (error) {
                        if (error.code !== 11000) throw error;
                    }
                }
            }
            if (webhookObject === "instagram") return;
        }

        // ==========================================
        // FACEBOOK LEADGEN WEBHOOK
        // ==========================================
        for (const entry of req.body?.entry || []) {
            const pageId = String(entry.id || "").trim();

            for (const change of Array.isArray(entry.changes) ? entry.changes : []) {
                if (change.field !== "leadgen") {
                    continue;
                }

                const value = change.value || {};
                const leadId = String(
                    value.leadgen_id || value.lead_id || ""
                ).trim();

                console.log("META LEADGEN EVENT RECEIVED:", {
                    pageId,
                    leadId: leadId || null,
                    hasLeadId: Boolean(leadId),
                });

                try {
                    if (!pageId || !leadId) {
                        console.error("META LEADGEN EVENT INVALID:", {
                            pageId: pageId || null,
                            hasLeadId: Boolean(leadId),
                        });
                        continue;
                    }

                    const integrations = await MetaIntegration.find({
                        pageId,
                        isActive: true,
                    })
                        .select("userId pageId pageName accessTokenEncrypted")
                        .limit(2);

                    if (integrations.length !== 1) {
                        console.error("META LEADGEN PAGE MAPPING ERROR:", {
                            pageId,
                            activeIntegrationCount: integrations.length,
                            reason:
                                integrations.length === 0
                                    ? "No active Page integration found"
                                    : "Multiple active Page integrations found",
                        });
                        continue;
                    }

                    const integration = integrations[0];
                    const token = decrypt(integration.accessTokenEncrypted);
                    let metaLead;

                    try {
                        metaLead = await meta.getLeadDetails(leadId, token);
                    } catch (error) {
                        console.error("META LEAD DETAILS FETCH FAILED:", {
                            pageId,
                            leadId,
                            error: metaGraphErrorDetails(error),
                        });
                        continue;
                    }

                    if (
                        !metaLead ||
                        typeof metaLead !== "object" ||
                        !Array.isArray(metaLead.field_data)
                    ) {
                        console.error("META LEAD DETAILS FETCH FAILED:", {
                            pageId,
                            leadId,
                            error: {
                                message:
                                    "Meta response did not contain lead field_data",
                            },
                        });
                        continue;
                    }

                    console.log("META LEAD DETAILS FETCHED:", {
                        pageId,
                        leadId,
                        fieldCount: metaLead.field_data.length,
                    });

                    const allowedFrom = getAllowedMetaLeadStart();
                    const metaCreatedAt = new Date(metaLead.created_time || "");

                    if (
                        !Number.isNaN(metaCreatedAt.getTime()) &&
                        metaCreatedAt < allowedFrom
                    ) {
                        console.log("META LEADGEN EVENT OUTSIDE PROCESSING WINDOW:", {
                            pageId,
                            leadId,
                            createdAt: metaLead.created_time,
                        });
                        continue;
                    }

                    const fields = fieldMap(metaLead.field_data);
                    const adId = String(
                        metaLead.ad_id || value.ad_id || ""
                    ).trim();
                    const campaignId = String(
                        metaLead.campaign_id || value.campaign_id || ""
                    ).trim();
                    const formId = String(
                        metaLead.form_id || value.form_id || ""
                    ).trim();
                    const source = detectMetaLeadSource(value, req, metaLead);
                    const name =
                        fields.full_name ||
                        [fields.first_name, fields.last_name]
                            .filter(Boolean)
                            .join(" ") ||
                        "Unknown";
                    const phone =
                        fields.phone_number || fields.phone || "";
                    const email = fields.email || "";
                    const fieldService =
                        fields.service || fields.treatment || "";
                    const hasWhatsAppOptIn = [
                        fields.whatsapp_opt_in,
                        fields.whatsapp_optin,
                        fields.whatsapp_consent,
                    ].some(isExplicitWhatsAppOptIn) ||
                        hasExplicitWhatsAppOptIn(fields);
                    const landingPage =
                        fields.form_name || integration.pageName || "";
                    const pageUrl =
                        fields.page_url || fields.website || "";
                    const metaLeadId = String(leadId);

                    if (!phone) {
                        console.error("META LEAD NOT SAVED:", {
                            pageId,
                            leadId,
                            reason:
                                "Lead details did not include the phone required by the CRM",
                        });
                        continue;
                    }

                    let lead = await Lead.findOne({
                        userId: integration.userId,
                        metaLeadId,
                    });
                    let created = false;

                    if (lead) {
                        if (hasWhatsAppOptIn && !lead.whatsappOptIn) {
                            lead.whatsappOptIn = true;
                            lead.whatsappOptInAt = new Date();
                            lead.whatsappOptInSource = "Meta Lead Ads";
                        }

                        const missingFields = {
                            metaPageId: pageId,
                            metaFormId: formId,
                            metaAdId: adId,
                            metaCampaignId: campaignId,
                            source,
                            service: fieldService,
                            landingPage,
                            pageUrl,
                            utmSource: source.toLowerCase(),
                            utmMedium: "paid_social",
                        };

                        for (const [field, fieldValue] of Object.entries(
                            missingFields
                        )) {
                            if (
                                fieldValue &&
                                !String(lead[field] || "").trim()
                            ) {
                                lead[field] = fieldValue;
                            }
                        }
                    } else {
                        lead = new Lead({
                            userId: integration.userId,
                            metaLeadId,
                            metaPageId: pageId,
                            metaFormId: formId,
                            metaAdId: adId,
                            metaCampaignId: campaignId,
                            name,
                            email,
                            phone,
                            whatsappOptIn: hasWhatsAppOptIn,
                            whatsappOptInAt: hasWhatsAppOptIn ? new Date() : null,
                            whatsappOptInSource: hasWhatsAppOptIn
                                ? "Meta Lead Ads"
                                : "",
                            source,
                            stage: "New",
                            service: fieldService,
                            landingPage,
                            pageUrl,
                            utmSource: source.toLowerCase(),
                            utmMedium: "paid_social",
                            firstNote: `Lead received from ${source} Lead Ads`,
                        });
                        created = true;
                    }

                    await lead.save();
                    console.log("META LEAD SAVED:", {
                        pageId,
                        leadId,
                        userId: String(integration.userId),
                        crmLeadId: String(lead._id),
                        created,
                    });

                    // Enrich campaign details BEFORE processing so the
                    // WhatsApp notification can include the campaign name.
                    if (campaignId || adId) {
                        try {
                            const campaignResult = await getMetaCampaignName(
                                campaignId,
                                adId,
                                token
                            );

                            if (campaignResult.errors.length) {
                                console.error(
                                    "META CAMPAIGN ENRICHMENT FAILED (OPTIONAL):",
                                    {
                                        pageId,
                                        leadId,
                                        errors: campaignResult.errors,
                                    }
                                );
                            }

                            let campaignEnrichmentChanged = false;
                            if (
                                campaignResult.campaignId &&
                                !String(lead.metaCampaignId || "").trim()
                            ) {
                                lead.metaCampaignId =
                                    campaignResult.campaignId;
                                campaignEnrichmentChanged = true;
                            }
                            if (
                                campaignResult.serviceName &&
                                !String(lead.service || "").trim()
                            ) {
                                lead.service = campaignResult.serviceName;
                                campaignEnrichmentChanged = true;
                            }
                            if (
                                campaignResult.campaignName &&
                                !String(lead.utmCampaign || "").trim()
                            ) {
                                lead.utmCampaign =
                                    campaignResult.campaignName;
                                campaignEnrichmentChanged = true;
                            }
                            if (campaignEnrichmentChanged) {
                                await lead.save();
                            }
                        } catch (error) {
                            console.error(
                                "META CAMPAIGN ENRICHMENT FAILED (OPTIONAL):",
                                {
                                    pageId,
                                    leadId,
                                    error: metaGraphErrorDetails(error),
                                }
                            );
                        }
                    }

                    try {
                        await processNewLead(lead, {
                            sendCustomerWelcome: created,
                        });
                    } catch (error) {
                        console.error("META LEAD PROCESSING FAILED:", {
                            pageId,
                            leadId,
                            crmLeadId: String(lead._id),
                            error: metaGraphErrorDetails(error),
                        });
                    }
                } catch (error) {
                    console.error("META LEAD EVENT FAILED:", {
                        pageId,
                        leadId: leadId || null,
                        error: metaGraphErrorDetails(error),
                    });
                }
            }
        }
    } catch (error) {
        console.error("META/WHATSAPP WEBHOOK PROCESSING ERROR:", error.response?.data || error.message);
    }
};

exports.debugLeadgenSubscription =
    async (req, res) => {
        const userId =
            requireUser(req, res);

        if (!userId) {
            return;
        }

        try {
            const requestedPageId =
                String(
                    req.query?.pageId ||
                        req.body?.pageId ||
                        ""
                ).trim();

            let integration = null;

            if (requestedPageId) {
                integration =
                    await MetaIntegration.findOne(
                        {
                            userId,
                            pageId:
                                requestedPageId,
                            isActive: true,
                        }
                    );
            } else {
                integration =
                    await MetaIntegration.findOne(
                        {
                            userId,
                            isActive: true,
                        }
                    ).sort({
                        updatedAt: -1,
                    });
            }

            if (!integration) {
                return res.status(404).json({
                    success: false,
                    message:
                        "Meta integration not found",
                });
            }

            const accessToken =
                decrypt(
                    integration
                        .accessTokenEncrypted
                );

            const subscription =
                await meta.getPageLeadgenSubscription(
                    integration.pageId,
                    accessToken
                );

            return res.json({
                success: true,

                pageId:
                    integration.pageId,

                pageName:
                    integration.pageName,

                userId:
                    integration.userId,

                subscription,
            });
        } catch (error) {
            console.error(
                "META DEBUG SUBSCRIPTION ERROR:",
                error.metaError ||
                    error.message
            );

            return res.status(500).json({
                success: false,
                message:
                    "Unable to check Meta Leadgen subscription",
                error:
                    error.metaError ||
                    error.message,
            });
        }
    };



exports.resubscribeMessages = async (req, res) => {
    const userId = requireUser(req, res);

    if (!userId) {
        return;
    }

    try {
        const integrations = await MetaIntegration.find({
            userId,
            isActive: true,
            instagramAccountId: {
                $exists: true,
                $nin: ["", null],
            },
        });

        if (!integrations.length) {
            return res.status(404).json({
                success: false,
                message: "No active Instagram integrations found",
            });
        }

        const results = [];

        for (const integration of integrations) {
            try {
                if (!integration.accessTokenEncrypted) {
                    throw new Error("Encrypted access token is missing");
                }

                const accessToken = decrypt(
                    integration.accessTokenEncrypted
                );

                if (!integration.instagramAccountId) {
                    throw new Error("Instagram account ID is missing");
                }

                const subscription =
                await meta.subscribePageToMessages(
                    integration.pageId,
                    accessToken
                );

                results.push({
                    instagramAccountId: integration.instagramAccountId,
                    username: integration.instagramUsername || "",
                    pageId: integration.pageId,
                    success: true,
                    subscription,
                });

                console.log(
                    "META INSTAGRAM MESSAGES RESUBSCRIPTION SUCCESS:",
                    integration.instagramAccountId,
                    subscription
                );
            } catch (error) {
                results.push({
                    instagramAccountId: integration.instagramAccountId,
                    pageId: integration.pageId,
                    success: false,
                    error: error.metaError || error.message,
                });

                console.error(
                    "META INSTAGRAM MESSAGES RESUBSCRIPTION ERROR:",
                    integration.instagramAccountId,
                    error.metaError || error.message
                );
            }
        }

        const successCount = results.filter(
            (item) => item.success
        ).length;

        return res.status(successCount > 0 ? 200 : 502).json({
            success: successCount > 0,
            message: `${successCount} of ${results.length} Instagram integrations subscribed successfully`,
            results,
        });
    } catch (error) {
        console.error(
            "META RESUBSCRIBE MESSAGES ERROR:",
            error.metaError || error.message
        );

        return res.status(500).json({
            success: false,
            message: "Unable to resubscribe Instagram messaging",
            error: error.metaError || error.message,
        });
    }
};



exports.verifyMessageSubscriptions = async (req, res) => {
    const userId = requireUser(req, res);

    if (!userId) {
        return;
    }

    try {
        const integration = await MetaIntegration.findOne({
            userId,
            isActive: true,
            instagramAccountId: {
                $exists: true,
                $nin: ["", null],
            },
        });

        if (!integration?.accessTokenEncrypted) {
            return res.status(404).json({
                success: false,
                message: "Active Instagram integration or token not found",
            });
        }

        const accessToken = decrypt(
            integration.accessTokenEncrypted
        );

        const [pageResult, instagramResult] = await Promise.allSettled([
            meta.getPageMessageSubscriptions(
                integration.pageId,
                accessToken
            ),
            meta.getInstagramMessageSubscriptions(
                integration.instagramAccountId,
                accessToken
            ),
        ]);

        return res.json({
            success: true,
            pageId: integration.pageId,
            instagramAccountId: integration.instagramAccountId,
            pageSubscriptions: pageResult.status === "fulfilled"
                ? pageResult.value
                : { error: pageResult.reason?.metaError || pageResult.reason?.message },
            instagramSubscriptions: instagramResult.status === "fulfilled"
                ? instagramResult.value
                : { error: instagramResult.reason?.metaError || instagramResult.reason?.message },
        });
    } catch (error) {
        console.error(
            "META MESSAGE SUBSCRIPTION VERIFY ERROR:",
            error.metaError || error.message
        );

        return res.status(502).json({
            success: false,
            error: error.metaError || error.message,
        });
    }
};



exports.verifyMessageSubscriptions = async (req, res) => {
    const userId = requireUser(req, res);

    if (!userId) {
        return;
    }

    try {
        const integration = await MetaIntegration.findOne({
            userId,
            isActive: true,
            instagramAccountId: {
                $exists: true,
                $nin: ["", null],
            },
        });

        if (!integration?.accessTokenEncrypted) {
            return res.status(404).json({
                success: false,
                message: "Active Instagram integration or token not found",
            });
        }

        const accessToken = decrypt(
            integration.accessTokenEncrypted
        );

        const [pageResult, instagramResult] = await Promise.allSettled([
            meta.getPageMessageSubscriptions(
                integration.pageId,
                accessToken
            ),
            meta.getInstagramMessageSubscriptions(
                integration.instagramAccountId,
                accessToken
            ),
        ]);

        return res.json({
            success: true,
            pageId: integration.pageId,
            instagramAccountId: integration.instagramAccountId,
            pageSubscriptions: pageResult.status === "fulfilled"
                ? pageResult.value
                : {
                    error: pageResult.reason?.metaError ||
                        pageResult.reason?.message,
                },
            instagramSubscriptions: instagramResult.status === "fulfilled"
                ? instagramResult.value
                : {
                    error: instagramResult.reason?.metaError ||
                        instagramResult.reason?.message,
                },
        });
    } catch (error) {
        console.error(
            "META MESSAGE SUBSCRIPTION VERIFY ERROR:",
            error.metaError || error.message
        );

        return res.status(502).json({
            success: false,
            error: error.metaError || error.message,
        });
    }
};


exports.debugMetaPermissions =
    async (req, res) => {
        const userId =
            requireUser(req, res);

        if (!userId) {
            return;
        }

        try {
            const requestedPageId =
                String(
                    req.query?.pageId ||
                        req.body?.pageId ||
                        ""
                ).trim();

            let integration = null;

            if (requestedPageId) {
                integration =
                    await MetaIntegration.findOne(
                        {
                            userId,
                            pageId:
                                requestedPageId,
                            isActive: true,
                        }
                    );
            } else {
                integration =
                    await MetaIntegration.findOne(
                        {
                            userId,
                            isActive: true,
                        }
                    ).sort({
                        updatedAt: -1,
                    });
            }

            if (!integration) {
                return res.status(404).json({
                    success: false,
                    message:
                        "Meta integration not found",
                });
            }

            const accessToken =
                decrypt(
                    integration
                        .accessTokenEncrypted
                );

            const graphVersion =
                process.env.META_GRAPH_VERSION ||
                process.env.META_GRAPH_API_VERSION ||
                "v25.0";

            const appId =
                process.env.META_APP_ID;

            const appSecret =
                process.env.META_APP_SECRET;

            if (
                !appId ||
                !appSecret
            ) {
                return res.status(503).json({
                    success: false,
                    message:
                        "Meta App credentials are not configured.",
                });
            }

            const appAccessToken =
                `${appId}|${appSecret}`;

            const response =
                await axios.get(
                    `https://graph.facebook.com/${graphVersion}/debug_token`,
                    {
                        params: {
                            input_token:
                                accessToken,

                            access_token:
                                appAccessToken,
                        },

                        timeout: 10000,
                    }
                );

            const tokenData =
                response.data?.data || {};

            let subscription = null;

            try {
                subscription =
                    await meta.getPageLeadgenSubscription(
                        integration.pageId,
                        accessToken
                    );
            } catch (
                subscriptionError
            ) {
                subscription = {
                    error:
                        subscriptionError.metaError ||
                        subscriptionError.message,
                };
            }

            const scopes =
                Array.isArray(
                    tokenData.scopes
                )
                    ? tokenData.scopes
                    : [];

            const requiredPermissions = [
                "leads_retrieval",
                "pages_manage_metadata",
                "pages_show_list",
                "pages_read_engagement",
                "ads_management",
            ];

            const permissionStatus =
                requiredPermissions.reduce(
                    (
                        result,
                        permission
                    ) => {
                        result[
                            permission
                        ] =
                            scopes.includes(
                                permission
                            );

                        return result;
                    },
                    {}
                );

            return res.json({
                success: true,

                page: {
                    id:
                        integration.pageId,

                    name:
                        integration.pageName,
                },

               token: {
    appId: tokenData.app_id || "",
    userId: tokenData.user_id || "",
    type: tokenData.type || "",
    application: tokenData.application || "",
    expiresAt: tokenData.expires_at || null,
    dataAccessExpiresAt:
        tokenData.data_access_expiration_time || null,
    isValid: Boolean(tokenData.is_valid),
    scopes,
},
                requiredPermissions,

                permissionStatus,

                missingPermissions:
                    requiredPermissions.filter(
                        (
                            permission
                        ) =>
                            !scopes.includes(
                                permission
                            )
                    ),

                leadgenSubscription:
                    subscription,
            });
        } catch (error) {
            console.error(
                "META DEBUG PERMISSIONS ERROR:",
                error.response?.data ||
                    error.message
            );

            return res.status(500).json({
                success: false,

                message:
                    "Unable to check Meta token permissions",

                error:
                    error.response?.data ||
                    error.message,
            });
        }
    };


    

const sendInboxMessage = async (req, res, allowedPlatforms) => {
  try {
    const context = await getWorkspaceContext(req);

    if (!context) {
      return res.status(401).json({
        success: false,
        message: "Authentication required",
      });
    }

    if (!hasPermission(context, "inbox.view")) {
      return res.status(403).json({
        success: false,
        message: "You do not have permission to access the inbox.",
      });
    }

    const conversationId = String(req.params.id || "");
    const text = String(req.body?.text || "").trim();

    if (!/^[a-f\d]{24}$/i.test(conversationId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid conversation ID",
      });
    }

    if (!text || text.length > 2000) {
      return res.status(400).json({
        success: false,
        message: "Message is required and must be at most 2000 characters.",
      });
    }

    const conversation = await MetaConversation.findOne({
      _id: conversationId,
      userId: context.workspaceOwnerId,
      platform: { $in: allowedPlatforms },
    });

    if (!conversation) {
      return res.status(404).json({
        success: false,
        message: "Conversation not found",
      });
    }

    if (conversation.status === "closed") {
      return res.status(409).json({
        success: false,
        message: "Reopen this conversation before replying.",
      });
    }

    // ==========================================
    // WHATSAPP REPLY
    // ==========================================

    if (conversation.platform === "whatsapp") {
      const integration = await WhatsAppIntegration.findOne({
        userId: context.workspaceOwnerId,
        phoneNumberId: conversation.pageId,
        isActive: true,
    });

      if (!integration) {
        return res.status(409).json({
          success: false,
          message: "Connected WhatsApp Business number was not found.",
        });
      }

      const accessToken = decrypt(
        integration.accessTokenEncrypted
      );

      const result = await meta.sendWhatsAppMessage({
          phoneNumberId: integration.phoneNumberId,
          accessToken,
        to: conversation.participantId,
        text,
      });

      const externalMessageId = String(
        result.messages?.[0]?.id || ""
      );

      const message = await MetaMessage.create({
        userId: context.workspaceOwnerId,
        conversationId: conversation._id,
        platform: "whatsapp",
        externalMessageId,
        senderId: integration.phoneNumberId,
        recipientId: conversation.participantId,
        direction: "outbound",
        messageType: "text",
        text,
        sentAt: new Date(),
        deliveryStatus: "sent",
      });

      conversation.lastMessageText = text;
      conversation.lastMessageAt = message.sentAt;
      conversation.lastMessageDirection = "outbound";

      await conversation.save();

      if (conversation.platform === "whatsapp") {
        const automationSettings = await WhatsAppAutomationSettings.findOne({
          userId: context.workspaceOwnerId,
        });
        if (!automationSettings || automationSettings.humanTakeoverEnabled === true) {
          conversation.aiPaused = true;
          conversation.aiPausedAt = new Date();
          await conversation.save();
        }
      }

      return res.status(200).json({
        success: true,
        message,
      });
    }

    // ==========================================
    // FACEBOOK / INSTAGRAM REPLY
    // ==========================================

    const integration = await MetaIntegration.findOne({
      userId: context.workspaceOwnerId,
      pageId: conversation.pageId,
      isActive: true,
    });

    if (!integration) {
      return res.status(409).json({
        success: false,
        message: "The connected Meta Page was not found. Reconnect it and try again.",
      });
    }

    const accessToken = decrypt(
      integration.accessTokenEncrypted
    );

    const result = await meta.sendConversationMessage({
      pageId: integration.pageId,
      recipientId: conversation.participantId,
      text,
      accessToken,
    });

    const externalMessageId = String(
      result.message_id || ""
    );

    const message = await MetaMessage.create({
      userId: context.workspaceOwnerId,
      conversationId: conversation._id,
      platform: conversation.platform,
      externalMessageId,
      senderId: conversation.pageId,
      recipientId: conversation.participantId,
      direction: "outbound",
      messageType: "text",
      text,
      sentAt: new Date(),
      deliveryStatus: "sent",
    });

    conversation.lastMessageText = text;
    conversation.lastMessageAt = message.sentAt;
    conversation.lastMessageDirection = "outbound";

    await conversation.save();

    return res.status(200).json({
      success: true,
      message,
    });

  } catch (error) {
    console.error(
      "META INBOX SEND ERROR:",
      error.metaError || error.message
    );

    return res.status(502).json({
      success: false,
      message:
        error.metaError?.message ||
        error.message ||
        "Unable to send message through Meta.",
    });
  }
};

exports.sendInboxMessage = (req, res) =>
  sendInboxMessage(req, res, ["facebook", "instagram"]);

exports.sendWhatsAppInboxMessage = (req, res) =>
  sendInboxMessage(req, res, ["whatsapp"]);

exports.resubscribeLeadgen = async (req, res) => {
    const userId = requireUser(req, res);
    if (!userId) return;

    try {
        const pageId = String(
            req.body?.pageId || ""
        ).trim();

        if (!pageId) {
            return res.status(400).json({
                success: false,
                message: "pageId is required",
            });
        }

        const integration = await MetaIntegration.findOne({
            userId,
            pageId,
            isActive: true,
        });

        if (!integration) {
            return res.status(404).json({
                success: false,
                message: "Active Meta Page integration not found",
            });
        }

        const accessToken = decrypt(
            integration.accessTokenEncrypted
        );

        const subscription = await meta.subscribePageToLeadgen(
            integration.pageId,
            accessToken
        );

        console.log(
            "META LEADGEN RESUBSCRIPTION SUCCESS:",
            integration.pageId,
            subscription
        );

        return res.json({
            success: true,
            pageId: integration.pageId,
            pageName: integration.pageName,
            subscription,
        });
    } catch (error) {
        console.error(
            "META LEADGEN RESUBSCRIPTION ERROR:",
            error.metaError || error.message
        );

        return res.status(502).json({
            success: false,
            message: "Leadgen resubscription failed",
            error: error.metaError || error.message,
        });
    }
};

// ==========================================
// COMPLETE WHATSAPP EMBEDDED SIGNUP
// ==========================================

exports.completeWhatsAppSignup = async (req, res) => {
    try {
        const context = await getWorkspaceContext(req);

        if (!context) {
            return res.status(401).json({
                success: false,
                message: "Authentication required",
            });
        }

        if (!hasPermission(context, "inbox.view")) {
            return res.status(403).json({
                success: false,
                message: "You do not have permission to connect WhatsApp.",
            });
        }

        const code = String(req.body?.code || "").trim();
        const wabaId = String(req.body?.wabaId || "").trim();
        const phoneNumberId = String(req.body?.phoneNumberId || "").trim();

        if (!code || !wabaId || !phoneNumberId) {
            return res.status(400).json({
                success: false,
                message: "WhatsApp signup details are incomplete.",
            });
        }

        const tokenResponse = await meta.exchangeWhatsAppSignupCode(code);
        const accessToken = tokenResponse.access_token;

        if (!accessToken) {
            throw new Error("Meta did not return an access token.");
        }

        const graphVersion =
            process.env.META_GRAPH_API_VERSION ||
            process.env.META_GRAPH_VERSION ||
            "v25.0";

        const phoneResponse = await axios.get(
            `https://graph.facebook.com/${graphVersion}/${phoneNumberId}`,
            {
                params: {
                    fields: "id,display_phone_number,verified_name",
                    access_token: accessToken,
                },
                timeout: 15000,
            }
        );

        const phone = phoneResponse.data || {};

        await meta.subscribeWhatsAppBusinessAccount(
            wabaId,
            accessToken
        );

        const integration = await WhatsAppIntegration.findOneAndUpdate(
            {
                userId: context.workspaceOwnerId,
                phoneNumberId,
            },
            {
                $set: {
                    whatsappBusinessAccountId: wabaId,
                    phoneNumberId,
                    displayPhoneNumber: phone.display_phone_number || "",
                    verifiedName: phone.verified_name || "",
                    accessTokenEncrypted: encrypt(accessToken),
                    isActive: true,
                    connectedAt: new Date(),
                },
            },
            {
                new: true,
                upsert: true,
                setDefaultsOnInsert: true,
            }
        );

        return res.json({
            success: true,
            message: "WhatsApp Business connected successfully.",
            integration: {
                phoneNumberId: integration.phoneNumberId,
                displayPhoneNumber: integration.displayPhoneNumber,
                verifiedName: integration.verifiedName,
                isActive: integration.isActive,
            },
        });

    } catch (error) {
        console.error(
            "WHATSAPP SIGNUP ERROR:",
            error.response?.data || error.message
        );

        return res.status(500).json({
            success: false,
            message:
                error.response?.data?.error?.message ||
                error.message ||
                "Unable to connect WhatsApp Business.",
        });
    }
};

// ==========================================
// GET WHATSAPP CONNECTION STATUS
// ==========================================

exports.getWhatsAppStatus = async (req, res) => {
    try {
        const context = await getWorkspaceContext(req);

        if (!context) {
            return res.status(401).json({
                success: false,
                message: "Authentication required",
            });
        }

        if (!hasPermission(context, "inbox.view")) {
            return res.status(403).json({
                success: false,
                message: "Permission denied",
            });
        }

        const integration = await WhatsAppIntegration.findOne({
            userId: context.workspaceOwnerId,
            isActive: true,
        }).select(
            "whatsappBusinessAccountId phoneNumberId displayPhoneNumber verifiedName isActive connectedAt"
        );

        return res.json({
            success: true,
            connected: Boolean(integration),
            integration: integration || null,
        });

    } catch (error) {
        console.error("WHATSAPP STATUS ERROR:", error.message);

        return res.status(500).json({
            success: false,
            message: "Unable to fetch WhatsApp status",
        });
    }
};


exports.testWhatsAppConnection = async (req, res) => {
  try {
    const result = await meta.testWhatsAppConnection();

    return res.json({
      success: true,
      message: "WhatsApp API connected successfully",
      data: result,
    });
  } catch (error) {
    console.error(
      "WhatsApp API Test Error:",
      error.metaError || error.message
    );

    return res.status(400).json({
      success: false,
      message: error.message,
      error: error.metaError || null,
    });
  }
};