const express = require("express");
const mongoose = require("mongoose");
const User = require("./models/User");
const cors = require("cors");
const dotenv = require("dotenv");

dotenv.config();

mongoose.set("bufferCommands", false);

const app = express();

const allowedCRMOrigins = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "https://salevitals.com",
    "https://www.salevitals.com",
];

app.use(
    cors({
        origin: (origin, callback) => {
            if (!origin) {
                return callback(null, true);
            }

            if (allowedCRMOrigins.includes(origin)) {
                return callback(null, true);
            }

            return callback(null, false);
        },
        methods: [
            "GET",
            "POST",
            "PUT",
            "PATCH",
            "DELETE",
            "OPTIONS",
        ],
        allowedHeaders: [
            "Content-Type",
            "Authorization",
            "x-api-key",
        ],
        credentials: true,
    })
);

app.use(
    express.json({
        limit: "10mb",
        verify: (req, res, buf) => {
            if (/^\/api\/payments?\/autopay\/webhook(?:\?|$)/.test(req.originalUrl)) {
                req.rawBody = Buffer.from(buf);
            }
        },
    })
);

app.use(
    express.urlencoded({
        extended: true,
        limit: "10mb",
    })
);



const authRoutes = require("./routes/authRoutes");
const paymentRoutes = require("./routes/paymentRoutes");
const serviceRoutes = require("./routes/serviceRoutes");
const teamMemberRoutes = require("./routes/teamMemberRoutes");
const roleRoutes = require("./routes/roleRoutes");
const leadRoutes = require("./routes/leadRoutes");
const leadIntegrationRoutes = require("./routes/leadIntegrationRoutes");
const metaIntegrationRoutes = require("./routes/metaIntegrationRoutes");
const googleIntegrationRoutes = require("./routes/googleIntegrationRoutes");
const notificationRoutes = require("./routes/notificationRoutes");
const contactRoutes = require("./routes/contactRoutes");
const crmDocumentRoutes = require("./routes/crmDocumentRoutes");
const { startFollowUpReminderScheduler } = require("./services/followUpReminderService");
const invoiceRoutes = require("./routes/invoiceRoutes");
const pharmacyRoutes = require("./routes/PharmacyRoutes");
const pharmacyInvoiceRoutes = require("./routes/PharmacyInvoiceRoutes");
const billingRoutes = require("./routes/billingRoutes");

// const adminRoutes = require("./routes/adminRoutes");
const aiAssistantRoutes = require("./routes/aiAssistantRoutes");
const aiKnowledgeRoutes = require("./routes/aiKnowledgeRoutes");
const aiConversationRoutes = require("./routes/aiConversationRoutes");
const aiWidgetRoutes = require("./routes/aiWidgetRoutes");

const leadSettingRoutes = require("./routes/leadSettingRoutes");
const leadWhatsAppRoutes = require("./routes/leadWhatsAppRoutes");
const { requireActiveSubscription } = require("./utils/subscriptionAccess");
const seedLeadSettings = require("./utils/seedLeadSettings");

app.use(
    "/api/ai-widget",
    cors({
        origin: true,
        methods: [
            "GET",
            "POST",
            "OPTIONS",
        ],
        allowedHeaders: [
            "Content-Type",
            "Authorization",
            "x-api-key",
        ],
        credentials: false,
    })
);

// Paid features: blocked while the workspace subscription is expired.
app.use("/api/services", requireActiveSubscription);
app.use("/api/team-members", requireActiveSubscription);
app.use("/api/roles", requireActiveSubscription);
app.use("/api/leads", requireActiveSubscription);
app.use("/api/integrations", requireActiveSubscription);
app.use("/api/notifications", requireActiveSubscription);
app.use("/api/contacts", requireActiveSubscription);
app.use("/api/documents", requireActiveSubscription);
app.use("/api/invoices", requireActiveSubscription);
app.use("/api/pharmacy", requireActiveSubscription);
app.use("/api/pharmacy-invoices", requireActiveSubscription);
app.use("/api/ai-assistant", requireActiveSubscription);
app.use("/api/ai-knowledge", requireActiveSubscription);
app.use("/api/ai-conversations", requireActiveSubscription);
app.use("/api/lead-settings", requireActiveSubscription);
app.use("/api/lead-whatsapp", requireActiveSubscription);

app.use("/api/auth", authRoutes);
app.use("/api/payment", paymentRoutes);
app.use("/api/payments", paymentRoutes);
app.use("/api/services", serviceRoutes);
app.use("/api/team-members", teamMemberRoutes);
app.use("/api/roles", roleRoutes);
app.use("/api/leads", leadRoutes);
app.use("/api/integrations", leadIntegrationRoutes);
app.use("/api/integrations/meta", metaIntegrationRoutes);
app.use("/api/integrations/google", googleIntegrationRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/contacts", contactRoutes);
app.use("/api/documents", crmDocumentRoutes);
app.use("/api/invoices", invoiceRoutes);
app.use("/api/pharmacy", pharmacyRoutes);
app.use("/api/pharmacy-invoices", pharmacyInvoiceRoutes);
app.use("/api/billing", billingRoutes);
// app.use("/api/admin", adminRoutes);

app.use("/api/ai-assistant", aiAssistantRoutes);
app.use("/api/ai-knowledge", aiKnowledgeRoutes);
app.use("/api/ai-conversations", aiConversationRoutes);
app.use("/api/ai-widget", aiWidgetRoutes);

app.use(
    "/api/lead-settings",
    leadSettingRoutes
);


app.use(
    "/api/lead-whatsapp",
    leadWhatsAppRoutes
);


app.get("/api/location", (req, res) => {
    const forwarded = String(
        req.headers["x-forwarded-for"] || ""
    );

    const countryCode = String(
        req.headers["cf-ipcountry"] ||
            req.headers["x-country-code"] ||
            ""
    ).toUpperCase();

    const ip =
        forwarded.split(",")[0].trim() ||
        req.ip;

    res.json({
        success: true,
        countryCode,
        ip,
    });
});

app.get("/api/health", (req, res) => {
    res.status(200).json({
        success: true,
        message: "Vitals Backend API is running",
        mongo: mongoose.connection.readyState === 1,
    });
});

app.get("/api/db-health", async (req, res) => {
    const start = Date.now();

    try {
        await mongoose.connection.db.admin().ping();

        res.json({
            success: true,
            mongo: true,
            responseTime: `${Date.now() - start}ms`,
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            mongo: false,
            error: error.message,
            responseTime: `${Date.now() - start}ms`,
        });
    }
});

app.get("/", (req, res) => {
    res.json({
        success: true,
        message: "SaleVitals Backend API is running",
    });
});

app.use((req, res) => {
    res.status(404).json({
        success: false,
        message: "API route not found",
    });
});

const PORT = process.env.PORT || 5000;

const mongoOptions = {
    maxPoolSize: 50,
    minPoolSize: 5,
    maxConnecting: 10,
    maxIdleTimeMS: 60000,
    serverSelectionTimeoutMS: 5000,
    connectTimeoutMS: 10000,
    socketTimeoutMS: 30000,
    heartbeatFrequencyMS: 10000,
    family: 4,
    bufferTimeoutMS: 5000,
};

mongoose
    .connect(process.env.MONGODB_URI, mongoOptions)
    .then(async () => {
        console.log("MongoDB connected successfully");
        console.log(
            `MongoDB readyState: ${mongoose.connection.readyState}`
        );

        await User.collection.createIndex(
            { email: 1 },
            {
                unique: true,
                name: "email_1",
            }
        );

        console.log("User email index ready");

        await seedLeadSettings();

        app.listen(PORT, "0.0.0.0", () => {
            console.log(
                `Backend running on http://localhost:${PORT}`
            );

            console.log(
                `Health check: http://localhost:${PORT}/api/health`
            );

            console.log(
                `DB health check: http://localhost:${PORT}/api/db-health`
            );

            console.log(
                `Services API: http://localhost:${PORT}/api/services`
            );

            console.log(
                `Leads API: http://localhost:${PORT}/api/leads`
            );

            console.log(
                `Lead Settings API: http://localhost:${PORT}/api/lead-settings`
            );

            console.log(
                `Roles API: http://localhost:${PORT}/api/roles`
            );

            console.log(
                `Website Lead API: http://localhost:${PORT}/api/integrations/website/lead`
            );

            console.log(
                `Invoices API: http://localhost:${PORT}/api/invoices`
            );

            console.log(
                `Billing API: http://localhost:${PORT}/api/billing`
            );

            console.log(
                `AI Widget API: http://localhost:${PORT}/api/ai-widget`
            );

            startFollowUpReminderScheduler().catch((error) =>
                console.error("Follow-up reminder scheduler failed to start:", error?.message || error)
            );
            console.log(
    `Pharmacy Invoices API: http://localhost:${PORT}/api/pharmacy-invoices`
);
        });
    })
    .catch((error) => {
        console.error("MongoDB connection failed:");
        console.error(error);
        process.exit(1);
    });

mongoose.connection.on("connected", () => {
    console.log("MongoDB connection established");
});

mongoose.connection.on("disconnected", () => {
    console.error("MongoDB disconnected");
});

mongoose.connection.on("error", (error) => {
    console.error("MongoDB error:", error.message);
});