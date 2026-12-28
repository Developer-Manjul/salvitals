const fs = require("fs");
const path = require("path");
const PDFDocument = require("pdfkit");

const ADDON_NAMES = {
    whatsapp_leads: "WhatsApp Lead Notifications",
    contacts: "Extra Contacts",
    ai_chat: "AI Chatbot",
    pharmacy_invoice: "Pharmacy Invoice",
};

const money = (value, currency = "INR") =>
    `${currency === "INR" ? "Rs." : "$"} ${Number(value || 0).toLocaleString("en-IN", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    })}`;

const dateText = (value) => {
    const date = value ? new Date(value) : null;
    if (!date || Number.isNaN(date.getTime())) return "-";
    return date.toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
    });
};

/*
 * Builds the rows of the invoice: what was bought (plan, setup fee,
 * add-ons), so the PDF shows exactly which plan and add-ons it covers.
 */
function buildInvoiceLines(order) {
    const lines = [];
    const currency = order.currency || "INR";

    if (order.orderType === "addon") {
        const name = order.addonName || ADDON_NAMES[order.addonType] || "Add-on";
        const packs = Number(order.addonMonths || 0);
        lines.push({
            description: name,
            detail: [
                packs > 0 ? `${packs} pack${packs > 1 ? "s" : ""}` : "",
                Number(order.addonQuota) > 0
                    ? `${Number(order.addonQuota).toLocaleString("en-IN")} included`
                    : "",
                order.addonExpiresAt ? `valid till ${dateText(order.addonExpiresAt)}` : "",
            ].filter(Boolean).join(" | "),
            amount: Number(order.amount || 0) - Number(order.tax || 0),
            currency,
        });
        return lines;
    }

    const months = Number(order.period || 0);
    lines.push({
        description: `${order.planName || order.planId || "Plan"} plan`,
        detail: months > 0 ? `${months} month${months > 1 ? "s" : ""}` : order.periodLabel || "",
        amount: Number(order.planAmount || 0),
        currency,
    });

    if (Number(order.setupFee) > 0) {
        lines.push({
            description: "One-time setup & integration fee",
            detail: "",
            amount: Number(order.setupFee),
            currency,
        });
    }

    for (const addon of order.addons || []) {
        const quota = Number(addon.quota || 0);
        lines.push({
            description: ADDON_NAMES[addon.addonType] || "Add-on",
            detail: [
                Number(addon.months) > 0
                    ? `${addon.months} month${addon.months > 1 ? "s" : ""}`
                    : "",
                quota > 0 ? `${quota.toLocaleString("en-IN")} included` : "",
            ].filter(Boolean).join(" | "),
            amount: Number(addon.amount || 0),
            currency,
        });
    }

    return lines;
}

function buildUsageLines(user) {
    const wa = user?.addons?.whatsapp_leads || {};
    const quota = Number(wa.freeQuota ?? 200) + Number(wa.quota || 0);
    const used = Number(wa.freeUsed || 0) + Number(wa.used || 0);

    return [
        {
            label: "WhatsApp Lead Notifications",
            used,
            total: quota,
            remaining: Math.max(quota - used, 0),
        },
    ];
}

const LOGO_PATH = path.join(__dirname, "..", "assets", "logo.png");

function buildInvoicePdf({ order, user }) {
    return new Promise((resolve, reject) => {
        const doc = new PDFDocument({
            size: "A4",
            margin: 40,
            info: {
                Title: `Invoice ${order.invoiceNumber || ""}`.trim(),
                Author: "SaleVitals",
            },
        });
        const chunks = [];
        doc.on("data", (chunk) => chunks.push(chunk));
        doc.on("end", () => resolve(Buffer.concat(chunks)));
        doc.on("error", reject);

        const currency = order.currency || "INR";
        const left = 40;
        const right = 555; // page width 595 - margin
        const width = right - left;
        const dark = "#16202a";
        const muted = "#6b7785";
        const line = "#e3e8ec";

        // Header: logo on the left, invoice details on the right.
        if (fs.existsSync(LOGO_PATH)) {
            doc.image(LOGO_PATH, left - 6, 28, { width: 96, height: 96 });
        } else {
            doc.fillColor("#236c73").fontSize(16).font("Helvetica-Bold").text("SaleVitals", left, 50);
        }

        doc.fillColor(dark).fontSize(16).font("Helvetica-Bold")
            .text("INVOICE", left, 48, { width, align: "right" });
        doc.fillColor(muted).fontSize(9).font("Helvetica")
            .text(`Invoice no: ${order.invoiceNumber || "-"}`, left, 70, { width, align: "right" })
            .text(`Date: ${dateText(order.createdAt)}`, left, 84, { width, align: "right" });

        doc.moveTo(left, 128).lineTo(right, 128).lineWidth(0.7).strokeColor(line).stroke();

        // Two columns with fixed widths so long names wrap, never overlap.
        const colGap = 30;
        const colWidth = (width - colGap) / 2;
        const rightX = left + colWidth + colGap;
        const label = (text, x, y) =>
            doc.fillColor(muted).fontSize(8).font("Helvetica-Bold").text(text, x, y, { width: colWidth, characterSpacing: 0.5 });

        label("BILLED TO", left, 142);
        doc.fillColor(dark).fontSize(10).font("Helvetica-Bold")
            .text(user?.clinicName || user?.name || "Customer", left, 156, { width: colWidth });
        doc.fillColor(muted).fontSize(9).font("Helvetica");
        if (user?.name && user?.clinicName) doc.text(user.name, left, doc.y + 2, { width: colWidth });
        if (user?.email) doc.text(user.email, left, doc.y + 2, { width: colWidth });
        const billedBottom = doc.y;

        label("PAYMENT", rightX, 142);
        doc.fillColor(dark).fontSize(9).font("Helvetica")
            .text("Status: Paid", rightX, 156, { width: colWidth })
            .text(`Payment ID: ${order.razorpayPaymentId || "-"}`, rightX, doc.y + 2, { width: colWidth });
        const paymentBottom = doc.y;

        // Items table
        let y = Math.max(billedBottom, paymentBottom) + 22;
        doc.rect(left, y, width, 22).fill("#f1f5f7");
        doc.fillColor(muted).fontSize(8).font("Helvetica-Bold")
            .text("DESCRIPTION", left + 10, y + 7, { characterSpacing: 0.5 })
            .text("AMOUNT", left, y + 7, { width: width - 10, align: "right", characterSpacing: 0.5 });
        y += 30;

        for (const item of buildInvoiceLines(order)) {
            doc.fillColor(dark).fontSize(10).font("Helvetica-Bold")
                .text(item.description, left + 10, y, { width: 330 });
            const descBottom = doc.y;
            doc.fillColor(dark).fontSize(10).font("Helvetica")
                .text(money(item.amount, currency), left, y, { width: width - 10, align: "right" });
            y = descBottom;

            if (item.detail) {
                doc.fillColor(muted).fontSize(8.5).font("Helvetica")
                    .text(item.detail, left + 10, y + 2, { width: 330 });
                y = doc.y;
            }

            y += 8;
            doc.moveTo(left, y).lineTo(right, y).lineWidth(0.5).strokeColor(line).stroke();
            y += 8;
        }

        // Totals (right aligned block)
        const tax = Number(order.tax || 0);
        const total = Number(order.amount || 0);
        const discount = Number(order.voucherDiscount || 0);
        const labelX = left + width - 230;
        const totalsRow = (labelText, value, bold = false) => {
            doc.fillColor(bold ? dark : muted).fontSize(bold ? 11 : 9)
                .font(bold ? "Helvetica-Bold" : "Helvetica")
                .text(labelText, labelX, y, { width: 110 })
                .text(value, labelX + 110, y, { width: 110 - 10, align: "right" });
            y += bold ? 22 : 16;
        };

        y += 4;
        if (discount > 0) {
            totalsRow(`Discount${order.voucherCode ? ` (${order.voucherCode})` : ""}`, `- ${money(discount, currency)}`);
        }
        totalsRow("Subtotal", money(total - tax, currency));
        totalsRow("GST", money(tax, currency));
        doc.moveTo(labelX, y).lineTo(right, y).lineWidth(0.7).strokeColor(line).stroke();
        y += 8;
        totalsRow("Total paid", money(total, currency), true);

        doc.fillColor(muted).fontSize(8).font("Helvetica")
            .text("This is a computer generated invoice and does not require a signature.", left, 790, {
                width,
                align: "center",
                lineBreak: false,
            });

        doc.end();
    });
}

module.exports = { buildInvoicePdf, buildInvoiceLines, buildUsageLines };
