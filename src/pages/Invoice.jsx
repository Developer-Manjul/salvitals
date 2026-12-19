import { useEffect, useMemo, useRef, useState } from "react";

import { getApiBaseUrl } from "../config/api";

import "../styles/Invoice.scss";

const API_BASE = getApiBaseUrl();
const COUNTRY_CURRENCY_MAP = {
  IN: { currency: "INR", locale: "en-IN" },
  US: { currency: "USD", locale: "en-US" },
  CA: { currency: "CAD", locale: "en-CA" },
  GB: { currency: "GBP", locale: "en-GB" },
  AU: { currency: "AUD", locale: "en-AU" },
  NZ: { currency: "NZD", locale: "en-NZ" },
  AE: { currency: "AED", locale: "en-AE" },
  SA: { currency: "SAR", locale: "en-SA" },
  SG: { currency: "SGD", locale: "en-SG" },
  MY: { currency: "MYR", locale: "en-MY" },
  DE: { currency: "EUR", locale: "de-DE" },
  FR: { currency: "EUR", locale: "fr-FR" },
  IT: { currency: "EUR", locale: "it-IT" },
  ES: { currency: "EUR", locale: "es-ES" },
  NL: { currency: "EUR", locale: "nl-NL" },
  IE: { currency: "EUR", locale: "en-IE" },
  JP: { currency: "JPY", locale: "ja-JP" },
  CN: { currency: "CNY", locale: "zh-CN" },
  HK: { currency: "HKD", locale: "en-HK" },
  ZA: { currency: "ZAR", locale: "en-ZA" },
  CH: { currency: "CHF", locale: "de-CH" },
};

const COUNTRY_CODE_ALIASES = {
  INDIA: "IN",
  "UNITED STATES": "US",
  "UNITED STATES OF AMERICA": "US",
  USA: "US",
  CANADA: "CA",
  "UNITED KINGDOM": "GB",
  UK: "GB",
  AUSTRALIA: "AU",
  "NEW ZEALAND": "NZ",
  UAE: "AE",
  "UNITED ARAB EMIRATES": "AE",
  SINGAPORE: "SG",
  MALAYSIA: "MY",
  GERMANY: "DE",
  FRANCE: "FR",
  ITALY: "IT",
  SPAIN: "ES",
  NETHERLANDS: "NL",
  IRELAND: "IE",
  JAPAN: "JP",
  CHINA: "CN",
  "HONG KONG": "HK",
  "SOUTH AFRICA": "ZA",
  SWITZERLAND: "CH",
};

const normalizeCountryCode = (value) => {
  if (!value) return "";

  if (typeof value === "object") {
    value =
      value.code ||
      value.countryCode ||
      value.isoCode ||
      value.iso2 ||
      value.name ||
      "";
  }

  const normalized = String(value).trim().toUpperCase();

  if (COUNTRY_CURRENCY_MAP[normalized]) return normalized;

  return COUNTRY_CODE_ALIASES[normalized] || "";
};

const normalizeCurrencyCode = (value) => {
  if (!value) return "";

  if (typeof value === "object") {
    value =
      value.code ||
      value.currencyCode ||
      value.isoCode ||
      value.name ||
      "";
  }

  const normalized = String(value).trim().toUpperCase();

  return /^[A-Z]{3}$/.test(normalized) ? normalized : "";
};

const getToken = () => {

  return (

    sessionStorage.getItem("token") ||

    sessionStorage.getItem("vitalsToken") ||

    sessionStorage.getItem("salevitals_token") ||

    localStorage.getItem("token") ||

    localStorage.getItem("vitalsToken") ||

    localStorage.getItem("salevitals_token") ||

    ""

  );

};

const api = async (url, options = {}) => {

  const token = getToken();

  const response = await fetch(`${API_BASE}${url}`, {

    ...options,

    headers: {

      "Content-Type": "application/json",

      ...(token ? { Authorization: `Bearer ${token}` } : {}),

      ...(options.headers || {}),

    },

  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {

    throw new Error(data.message || "Something went wrong");

  }

  return data;

};

const today = () => {

  const date = new Date();

  return date.toISOString().split("T")[0];

};

const emptyItem = () => ({

  id: Date.now() + Math.random(),

  serviceId: "",

  serviceName: "",

  cost: "",

  gst: 18,

});

const findPreviousInvoiceForCustomer = (invoices, customer) => {
  const customerId = String(customer?._id || customer?.id || "");
  const byCustomerId = customerId
    ? invoices.find(
        (invoice) => String(invoice.customerId || "") === customerId
      )
    : null;
  if (byCustomerId) {
    return byCustomerId;
  }

  const patientId = String(customer?.patientId || "");
  const byPatientId = patientId
    ? invoices.find((invoice) => String(invoice.patientId || "") === patientId)
    : null;
  if (byPatientId) {
    return byPatientId;
  }

  const phone = String(customer?.phone || "").replace(/\D/g, "");
  const email = String(customer?.email || "").trim().toLowerCase();
  return invoices.find((invoice) => {
    const invoicePhone = String(invoice.customerPhone || "").replace(/\D/g, "");
    const invoiceEmail = String(invoice.customerEmail || "").trim().toLowerCase();
    const phoneComparable = phone && invoicePhone;
    const emailComparable = email && invoiceEmail;
    const phoneMatches = phoneComparable && phone === invoicePhone;
    const emailMatches = emailComparable && email === invoiceEmail;

    return (
      (phoneMatches || emailMatches) &&
      (!phoneComparable || phoneMatches) &&
      (!emailComparable || emailMatches)
    );
  }) || null;
};

const calculateItem = (item) => {

  const cost = Number(item.cost) || 0;

  const gst = Number(item.gst) || 0;

  const gstAmount = cost - cost / (1 + gst / 100);

  const baseAmount = cost - gstAmount;

  return {

    total: cost,

    gstAmount,

    baseAmount,

  };

};

const getProfileValue = (profile, keys) => {

  for (const key of keys) {

    const value = profile?.[key];

    if (value !== null && value !== undefined && String(value).trim()) {

      return String(value).trim();

    }

  }

  return "";

};

export default function Invoice() {

  const [view, setView] = useState("list");

  const [loading, setLoading] = useState(false);

  const [saving, setSaving] = useState(false);

  const [editingInvoiceId, setEditingInvoiceId] = useState("");

  const [error, setError] = useState("");

  const [success, setSuccess] = useState("");

  const [search, setSearch] = useState("");

  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [serviceFilter, setServiceFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");

  const [invoices, setInvoices] = useState([]);

  const [services, setServices] = useState([]);

  const [customers, setCustomers] = useState([]);

  const [profile, setProfile] = useState(null);

  const [billingProfile, setBillingProfile] = useState(null);

  const [selectedCustomer, setSelectedCustomer] = useState(null);

  const [showPreview, setShowPreview] = useState(false);

  const [customerQuery, setCustomerQuery] = useState("");

  const [customerSearchOpen, setCustomerSearchOpen] = useState(false);

  const [serviceSearchOpen, setServiceSearchOpen] = useState("");

  const [addingCustomer, setAddingCustomer] = useState(false);

  const pdfExportRef = useRef(null);

  const [invoice, setInvoice] = useState({

    invoiceNumber: "",

    invoiceDate: today(),

    countryCode: "",

    currencyCode: "",

    currencySymbol: "",

    taxType: "GST",

    customerId: "",

    patientId: "",

    customerName: "",

    customerEmail: "",

    customerPhone: "",

    customerAge: "",

    customerAddress: "",

    paymentMode: "",

    notes: "",

    items: [emptyItem()],

  });

  useEffect(() => {

    loadProfile();

    loadInvoices();

    loadServices();

    loadCustomers();

  }, []);

  useEffect(() => {

    const handleKeyDown = (event) => {

      if (event.key === "Escape") {

        setShowPreview(false);

      }

    };

    window.addEventListener("keydown", handleKeyDown);

    return () => window.removeEventListener("keydown", handleKeyDown);

  }, []);

  const loadProfile = async () => {

    try {

      const data = await api("/api/auth/profile");

      if (data.success) {

        setProfile(data.user);

        if (data.workspaceOwnerProfile) {

          setBillingProfile(data.workspaceOwnerProfile);

        }

      }

    } catch (error) {

      console.error("Profile load error:", error);

    }

  };

  const loadInvoices = async () => {
    try {
      setLoading(true);

      const data = await api("/api/invoices");

      let invoiceList = Array.isArray(data.invoices)
        ? data.invoices
        : [];
      let ownerProfile = billingProfile || profile || null;

      try {
        const profileData = await api("/api/auth/profile");

        if (profileData?.success) {
          if (profileData.workspaceOwnerProfile) {
            ownerProfile = profileData.workspaceOwnerProfile;
            setBillingProfile(profileData.workspaceOwnerProfile);
          } else if (profileData.user) {
            ownerProfile = profileData.user;

            if (!profileData.user.workspaceOwner) {
              setBillingProfile(profileData.user);
            }
          }

          if (profileData.user) {
            setProfile(profileData.user);
          }
        }
      } catch (profileError) {
        console.error("Invoice owner profile load error:", profileError);
      }

      const ownerCountry = normalizeCountryCode(
        ownerProfile?.countryCode ||
        ownerProfile?.country_code ||
        ownerProfile?.country ||
        ownerProfile?.billingCountry ||
        ownerProfile?.billingCountryCode
      );

      const ownerCurrency = normalizeCurrencyCode(
        ownerProfile?.currencyCode ||
        ownerProfile?.currency_code ||
        ownerProfile?.currency ||
        ownerProfile?.billingCurrency ||
        ownerProfile?.billingCurrencyCode
      );

      const finalCountry =
        ownerCountry ||
        (ownerCurrency === "INR" ? "IN" : "");

      const finalCurrency =
        finalCountry === "IN"
          ? "INR"
          : ownerCurrency ||
          COUNTRY_CURRENCY_MAP[finalCountry]?.currency ||
          "USD";
      invoiceList = invoiceList.map((item) => {
        const itemCountry = normalizeCountryCode(
          item.countryCode ||
          item.billedBy?.countryCode
        );

        const itemTaxLabel = String(
          item.taxLabel ||
          item.billedBy?.taxLabel ||
          ""
        ).toUpperCase();

        const isIndia =
          finalCountry === "IN" ||
          itemCountry === "IN" ||
          itemTaxLabel === "GST";

        return {
          ...item,

          countryCode: isIndia
            ? "IN"
            : itemCountry || finalCountry,

          currencyCode: isIndia
            ? "INR"
            : item.currencyCode ||
            finalCurrency,

          currencySymbol: isIndia
            ? "₹"
            : item.currencySymbol || "",

          taxLabel: isIndia
            ? "GST"
            : item.taxLabel || "Tax",

          billedBy: {
            ...(item.billedBy || {}),
            ...(ownerProfile || {}),
            countryCode: isIndia
              ? "IN"
              : item.billedBy?.countryCode || finalCountry,
            currencyCode: isIndia
              ? "INR"
              : item.billedBy?.currencyCode || finalCurrency,
            currencySymbol: isIndia
              ? "₹"
              : item.billedBy?.currencySymbol || "",
            taxLabel: isIndia
              ? "GST"
              : item.billedBy?.taxLabel || "Tax",
          },
        };
      });

      setInvoices(invoiceList);
    } catch (error) {
      console.error("Invoice load error:", error);
      setInvoices([]);
    } finally {
      setLoading(false);
    }
  };

  const loadServices = async () => {

    try {

      const data = await api("/api/services");

      setServices(

        Array.isArray(data.services)

          ? data.services

          : Array.isArray(data.data)

            ? data.data

            : []

      );

    } catch (error) {

      console.error("Services load error:", error);

      setServices([]);

    }

  };

  const loadCustomers = async () => {

    try {

      const data = await api("/api/contacts");

      setCustomers(

        Array.isArray(data.contacts)

          ? data.contacts

          : Array.isArray(data.customers)

            ? data.customers

            : Array.isArray(data.data)

              ? data.data

              : []

      );

    } catch (error) {

      console.error("Customer load error:", error);

      setCustomers([]);

    }

  };

  const periodInvoices = useMemo(() => {
    return invoices.filter((item) => {
      const rawDate = item.invoiceDate || item.date || item.createdAt;
      if (!rawDate) return !dateFrom && !dateTo;
      const parsed = new Date(rawDate);
      if (Number.isNaN(parsed.getTime())) return !dateFrom && !dateTo;
      const invoiceDay = `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, "0")}-${String(parsed.getDate()).padStart(2, "0")}`;
      if (dateFrom && invoiceDay < dateFrom) return false;
      if (dateTo && invoiceDay > dateTo) return false;
      return true;
    });
  }, [invoices, dateFrom, dateTo]);

  const serviceOptions = useMemo(() => {
    const names = invoices.flatMap((item) => {
      if (Array.isArray(item.items) && item.items.length) {
        return item.items.map((service) => service.serviceName || service.name || "");
      }
      return [item.serviceName || ""];
    });
    return [...new Set(names.map((name) => String(name).trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  }, [invoices]);

  const filteredInvoices = useMemo(() => {
    const value = search.trim().toLowerCase();
    return periodInvoices.filter((item) => {
      const serviceName = String(item.serviceName || item.items?.[0]?.serviceName || "");
      const allServices = Array.isArray(item.items) ? item.items.map((service) => service.serviceName || service.name || "").join(" ") : serviceName;
      const status = String(item.paymentStatus || item.status || "Draft").toLowerCase();
      const matchesSearch = !value ||
        String(item.invoiceNumber || "").toLowerCase().includes(value) ||
        String(item.patientId || "").toLowerCase().includes(value) ||
        String(item.customerName || "").toLowerCase().includes(value) ||
        allServices.toLowerCase().includes(value);
      const matchesService = serviceFilter === "all" || allServices.toLowerCase().includes(serviceFilter.toLowerCase());
      const matchesStatus = statusFilter === "all" || status === statusFilter.toLowerCase();
      return matchesSearch && matchesService && matchesStatus;
    });
  }, [periodInvoices, search, serviceFilter, statusFilter]);

  const INVOICES_PER_PAGE = 15;
  const [currentPage, setCurrentPage] = useState(1);
  const totalPages = Math.max(1, Math.ceil(filteredInvoices.length / INVOICES_PER_PAGE));

  useEffect(() => {
    setCurrentPage(1);
  }, [search, serviceFilter, statusFilter, dateFrom, dateTo]);

  useEffect(() => {
    setCurrentPage((page) => Math.min(page, totalPages));
  }, [totalPages]);

  const paginatedInvoices = useMemo(() => {
    const start = (currentPage - 1) * INVOICES_PER_PAGE;
    return filteredInvoices.slice(start, start + INVOICES_PER_PAGE);
  }, [filteredInvoices, currentPage]);

  const paginationStart = filteredInvoices.length === 0 ? 0 : (currentPage - 1) * INVOICES_PER_PAGE + 1;
  const paginationEnd = Math.min(currentPage * INVOICES_PER_PAGE, filteredInvoices.length);

  const pageNumbers = useMemo(() => {
    const pages = [];
    const start = Math.max(1, Math.min(currentPage - 2, totalPages - 4));
    const end = Math.min(totalPages, start + 4);
    for (let page = start; page <= end; page += 1) pages.push(page);
    return pages;
  }, [currentPage, totalPages]);

  const invoiceStats = useMemo(() => {
    const getInvoiceAmount = (item) => Math.max(0, Number(item.total ?? item.grandTotal ?? item.amount ?? 0) || 0);
    const now = new Date();
    const currentMonthInvoices = invoices.filter((item) => {
      const rawDate = item.invoiceDate || item.date || item.createdAt;
      if (!rawDate) return false;
      const date = new Date(rawDate);
      return !Number.isNaN(date.getTime()) && date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth();
    });
    const selectedPeriodRevenue = periodInvoices.reduce((sum, item) => sum + getInvoiceAmount(item), 0);
    const monthlyRevenue = currentMonthInvoices.reduce((sum, item) => sum + getInvoiceAmount(item), 0);
    return {
      count: periodInvoices.length,
      monthlyCount: currentMonthInvoices.length,
      monthlyRevenue,
      totalRevenue: selectedPeriodRevenue,
    };
  }, [invoices, periodInvoices]);

  const exportInvoices = () => {
    const columns = [
      ["Invoice Number", (item) => item.invoiceNumber || ""],
      ["Patient ID", (item) => item.patientId || ""],
      ["Customer", (item) => item.customerName || ""],
      ["Phone", (item) => item.customerPhone || ""],
      ["Date", (item) => item.invoiceDate || item.date || ""],
      ["Service", (item) => item.serviceName || item.items?.map((service) => service.serviceName).filter(Boolean).join("; ") || ""],
      ["Cost", (item) => Number(item.total ?? item.grandTotal) || 0],
      ["Payment Mode", (item) => item.paymentMode || ""],
      ["Status", (item) => item.status || "Draft"],
    ];
    const escapeCsv = (value) => `"${String(value ?? "").replace(/"/g, '""')}"`;
    const rows = [
      columns.map(([heading]) => escapeCsv(heading)).join(","),
      ...filteredInvoices.map((item) =>
        columns.map(([, getter]) => escapeCsv(getter(item))).join(",")
      ),
    ];
    const blob = new Blob(["\uFEFF", rows.join("\r\n")], {
      type: "text/csv;charset=utf-8;",
    });
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `invoices-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(url);
  };

  const totals = useMemo(() => {

    let subtotal = 0;

    let gstAmount = 0;

    let grandTotal = 0;

    invoice.items.forEach((item) => {

      const result = calculateItem(item);

      subtotal += result.baseAmount;

      gstAmount += result.gstAmount;

      grandTotal += result.total;

    });

    return { subtotal, gstAmount, grandTotal };

  }, [invoice.items]);

  const getBillingCountryCode = () => {
    const billing = getBillingProfile() || {};

    return normalizeCountryCode(
      billing.countryCode ||
      billing.country_code ||
      billing.country ||
      billing.billingCountry ||
      billing.location?.countryCode ||
      billing.location?.country ||
      (!profile?.workspaceOwner && (profile?.countryCode || profile?.country))
    );
  };

  const getBillingCurrencyCode = () => {
    const billing = getBillingProfile() || {};

    return normalizeCurrencyCode(
      billing.currencyCode ||
      billing.currency_code ||
      billing.currency ||
      billing.billingCurrency ||
      (!profile?.workspaceOwner && (profile?.currencyCode || profile?.currency))
    );
  };

  const getInvoiceCountryCode = () =>
    normalizeCountryCode(invoice.countryCode) ||
    getBillingCountryCode() ||
    (getBillingCurrencyCode() === "INR" ? "IN" : "") ||
    (!getBillingCurrencyCode() ? "IN" : "");

  const getInvoiceCurrencyCode = () => {
    const countryCode = getInvoiceCountryCode();
    if (countryCode === "IN") {
      return "INR";
    }

    const savedCurrency = normalizeCurrencyCode(invoice.currencyCode);

    if (savedCurrency) return savedCurrency;

    const profileCurrency = getBillingCurrencyCode();

    if (profileCurrency) return profileCurrency;

    return COUNTRY_CURRENCY_MAP[countryCode]?.currency || "INR";
  };

  const getInvoiceLocale = () => {
    const countryCode = getInvoiceCountryCode();
    const currencyCode = getInvoiceCurrencyCode();

    return (
      COUNTRY_CURRENCY_MAP[countryCode]?.locale ||
      (currencyCode === "INR" ? "en-IN" : "en-US")
    );
  };

  const getInvoiceCurrencySymbol = () => {
    if (invoice.currencySymbol) return invoice.currencySymbol;

    try {
      const parts = new Intl.NumberFormat(getInvoiceLocale(), {
        style: "currency",
        currency: getInvoiceCurrencyCode(),
        maximumFractionDigits: 2,
      }).formatToParts(0);

      return (
        parts.find((part) => part.type === "currency")?.value ||
        getInvoiceCurrencyCode()
      );
    } catch {
      return getInvoiceCurrencyCode();
    }
  };

  const isIndiaInvoice = () => getInvoiceCountryCode() === "IN";

  const getTaxLabel = () => (isIndiaInvoice() ? "GST" : "Tax");

  const formatCurrency = (value, currencyCodeOverride = "") => {
    const currencyCode =
      normalizeCurrencyCode(currencyCodeOverride) || getInvoiceCurrencyCode();

    const countryCode = getInvoiceCountryCode();

    const locale =
      COUNTRY_CURRENCY_MAP[countryCode]?.locale ||
      (currencyCode === "INR" ? "en-IN" : "en-US");

    try {
      return new Intl.NumberFormat(locale, {
        style: "currency",
        currency: currencyCode,
        maximumFractionDigits: currencyCode === "JPY" ? 0 : 2,
      }).format(Number(value) || 0);
    } catch {
      return `${currencyCode} ${(Number(value) || 0).toFixed(2)}`;
    }
  };

  const formatDate = (value) => {

    if (!value) return "-";

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {

      return value;

    }

    return date.toLocaleDateString("en-IN", {

      day: "2-digit",

      month: "short",

      year: "numeric",

    });

  };

  const getBillingProfile = () => {

    const isTeamMember = Boolean(profile?.workspaceOwner);

    if (billingProfile) return billingProfile;

    if (!isTeamMember) return profile || {};

    return {};

  };

  const getBusinessName = () =>

    getProfileValue(getBillingProfile(), ["displayName", "clinicName", "businessName", "name"]) ||

    "SaleVitals";

  const getBusinessOwner = () =>

    getProfileValue(getBillingProfile(), ["name", "ownerName", "doctorName"]);

  const getBusinessAddress = () =>

    getProfileValue(getBillingProfile(), ["address", "clinicAddress", "businessAddress"]);

  const getBusinessPhone = () =>

    getProfileValue(getBillingProfile(), ["phone", "mobile", "contactNumber"]);

  const getBusinessEmail = () =>

    getProfileValue(getBillingProfile(), ["email", "businessEmail"]);

  const getBusinessGstin = () =>

    getProfileValue(getBillingProfile(), ["gstin", "gstNumber", "gstNo"]);

  const getBusinessPan = () =>

    getProfileValue(getBillingProfile(), ["pan", "panNumber", "pan_number"]);

  const getBusinessLogo = () =>

    getProfileValue(getBillingProfile(), ["clinicLogo", "logo", "businessLogo", "profileImage"]);

  const openCreateInvoice = () => {

    setError("");

    setSuccess("");

    setShowPreview(false);

    setSelectedCustomer(null);

    setCustomerQuery("");

    setCustomerSearchOpen(false);

    setServiceSearchOpen("");

    setEditingInvoiceId("");

    setInvoice({

      invoiceNumber: "",

      invoiceDate: today(),
      countryCode: getBillingCountryCode(),

      currencyCode:
        getBillingCurrencyCode() ||
        COUNTRY_CURRENCY_MAP[getBillingCountryCode()]?.currency ||
        "USD",

      currencySymbol: "",

      taxType: getBillingCountryCode() === "IN" ? "GST" : "Tax",

      customerId: "",

      patientId: "",

      customerName: "",

      customerEmail: "",

      customerPhone: "",

      customerAge: "",

      customerAddress: "",

      paymentMode: "",

      notes: "",

      items: [emptyItem()],

    });

    setView("create");

  };

  const handleCustomerInput = (value) => {

    setCustomerQuery(value);

    setCustomerSearchOpen(true);

    setSelectedCustomer(null);

    setInvoice((prev) => ({

      ...prev,

      customerId: "",

      patientId: "",

      customerName: value,

      customerEmail: "",

      customerPhone: "",

      customerAge: "",

      customerAddress: "",

    }));

  };

  const selectCustomer = async (customer) => {

    const customerId = customer?._id || customer?.id || "";

    const customerName =

      customer?.name ||

      customer?.fullName ||

      customer?.patientName ||

      "";

    const previousInvoice = findPreviousInvoiceForCustomer(invoices, customer);
    const customerEmail = customer?.email || previousInvoice?.customerEmail || "";
    const customerPhone = customer?.phone || previousInvoice?.customerPhone || "";
    const customerAge =
      customer?.age || customer?.customerAge || previousInvoice?.customerAge || "";
    const customerAddress =
      customer?.address || previousInvoice?.customerAddress || "";

    setSelectedCustomer(customer || null);

    setCustomerQuery(customerName);

    setCustomerSearchOpen(false);

    setInvoice((prev) => ({

      ...prev,

      customerId,

      patientId:
        editingInvoiceId
          ? prev.patientId
          : customer?.patientId || "",

      customerName,

      customerEmail,

      customerPhone,

      customerAge,

      customerAddress,

    }));

    const needsCustomerResolution =
      !customer?.patientId ||
      (customerPhone && !customer?.phone) ||
      (customerEmail && !customer?.email);
    if (!customerId || !needsCustomerResolution) {
      return;
    }

    try {
      const data = await api("/api/invoices/resolve-customer", {
        method: "POST",
        body: JSON.stringify({
          customerId,
          customerName,
          customerEmail,
          customerPhone,
          customerAge,
        }),
      });

      if (!data.contact) {
        throw new Error("Unable to load this customer's Patient ID.");
      }

      const resolvedCustomer = data.contact;
      const resolvedCustomerId = String(
        resolvedCustomer._id || resolvedCustomer.id || customerId
      );

      setCustomers((previous) => [
        resolvedCustomer,
        ...previous.filter(
          (item) =>
            String(item?._id || item?.id) !== resolvedCustomerId
        ),
      ]);
      setSelectedCustomer(resolvedCustomer);
      setInvoice((previous) => {
        if (
          String(previous.customerId || "") !==
          String(customerId || "")
        ) {
          return previous;
        }

        return {
          ...previous,
          customerId: resolvedCustomerId,
          patientId: editingInvoiceId
            ? previous.patientId || resolvedCustomer.patientId || ""
            : resolvedCustomer.patientId || "",
          customerEmail:
            previous.customerEmail || resolvedCustomer.email || customerEmail,
          customerPhone:
            previous.customerPhone || resolvedCustomer.phone || customerPhone,
          customerAge:
            previous.customerAge || resolvedCustomer.age || customerAge,
        };
      });
    } catch (error) {
      setError(error.message || "Unable to load the customer's Patient ID.");
    }

  };

  const addNewCustomer = async () => {

    const name = customerQuery.trim();

    if (!name) {

      return;

    }

    const existing = customers.filter((customer) => {

      const customerName =

        customer?.name ||

        customer?.fullName ||

        customer?.patientName ||

        "";

      return customerName.trim().toLowerCase() === name.toLowerCase();
    });

    if (existing.length === 1) {
      selectCustomer(existing[0]);
      return;
    }

    if (existing.length > 1) {
      setError("Multiple customers have this name. Select the correct customer from the list.");
      return;
    }

    try {

      setAddingCustomer(true);

      setError("");

      const data = await api("/api/invoices/resolve-customer", {

        method: "POST",

        body: JSON.stringify({

          customerName: name,

        }),

      });

      if (!data.contact) {
        throw new Error("The customer was not saved.");
      }

      const contact = data.contact;

      setCustomers((prev) => [

        contact,

        ...prev.filter(

          (item) =>

            String(item?._id || item?.id) !==

            String(contact?._id || contact?.id)

        ),

      ]);

      selectCustomer(contact);

    } catch (error) {

      setError(error.message || "Unable to add customer.");

    } finally {

      setAddingCustomer(false);

    }

  };

  const updateCustomerField = (field, value) => {

    setInvoice((prev) => ({ ...prev, [field]: value }));

    setSelectedCustomer(null);

    if (field === "customerName") {

      setCustomerQuery(value);

      setCustomerSearchOpen(true);

    }

  };

  const updateItem = (itemId, field, value) => {

    setInvoice((prev) => ({

      ...prev,

      items: prev.items.map((item) =>

        item.id === itemId ? { ...item, [field]: value } : item

      ),

    }));

  };

  const selectService = (itemId, serviceId) => {

    const service = services.find(

      (item) => String(item._id || item.id) === String(serviceId)

    );

    if (!service) {

      updateItem(itemId, "serviceId", "");

      return;

    }

    const serviceName =

      service.name || service.title || service.serviceName || "";

    const serviceCost =

      service.cost ?? service.price ?? service.amount ?? "";

    setInvoice((prev) => ({

      ...prev,

      items: prev.items.map((item) =>

        item.id === itemId

          ? {

            ...item,

            serviceId: service._id || service.id || "",

            serviceName,

            cost: serviceCost,

            gst: Number(service.gst) || 18,

          }

          : item

      ),

    }));

  };

  const handleServiceInput = (itemId, value) => {

    updateItem(itemId, "serviceName", value);

    updateItem(itemId, "serviceId", "");

    setServiceSearchOpen(itemId);

  };

  const selectExistingService = (itemId, service) => {

    selectService(itemId, service?._id || service?.id || "");

    setServiceSearchOpen("");

  };

  const addCustomService = (itemId) => {

    setServiceSearchOpen("");

  };

  const addItem = () => {

    setInvoice((prev) => ({

      ...prev,

      items: [...prev.items, emptyItem()],

    }));

  };

  const removeItem = (itemId) => {

    setInvoice((prev) => {

      if (prev.items.length === 1) {

        return prev;

      }

      return {

        ...prev,

        items: prev.items.filter((item) => item.id !== itemId),

      };

    });

  };

  const buildPayload = () => ({

    invoiceNumber: invoice.invoiceNumber,

    invoiceDate: invoice.invoiceDate,

    countryCode: getInvoiceCountryCode(),

    currencyCode: getInvoiceCurrencyCode(),

    currencySymbol: getInvoiceCurrencySymbol(),

    taxType: getTaxLabel(),

    customerId: invoice.customerId,

    patientId: invoice.patientId,

    customerName: invoice.customerName,

    customerEmail: invoice.customerEmail,

    customerPhone: invoice.customerPhone,

    customerAge: invoice.customerAge,

    customerAddress: invoice.customerAddress,

    paymentMode: invoice.paymentMode,

    notes: invoice.notes,

    billedBy: getBillingProfile(),

    items: invoice.items.map((item) => {

      const result = calculateItem(item);

      return {

        serviceId: item.serviceId,

        serviceName: item.serviceName,

        quantity: 1,

        cost: Number(item.cost),

        gst: Number(item.gst),

        taxRate: Number(item.gst),

        baseAmount: result.baseAmount,

        gstAmount: result.gstAmount,

        taxAmount: result.gstAmount,

        total: result.total,

      };

    }),

    subtotal: totals.subtotal,

    gstAmount: totals.gstAmount,

    taxAmount: totals.gstAmount,

    total: totals.grandTotal,

    status: "Draft",

  });

  const buildWhatsAppMessage = (invoiceData = invoice) => {

    const businessName = getBusinessName();

    const customerName = invoiceData.customerName || "Customer";

    const invoiceNumber = invoiceData.invoiceNumber || "";

    const invoiceDate = formatDate(invoiceData.invoiceDate);

    const total = invoiceData.total ?? totals.grandTotal;

    const messageCurrency = invoiceData.currencyCode || getInvoiceCurrencyCode();

    return `Hello ${customerName}, 👋\n\nThank you for choosing ${businessName}.\n\nYour invoice ${invoiceNumber} is ready. Please find the invoice PDF attached with this message.\n\nInvoice Date: ${invoiceDate}\nInvoice Amount: ${formatCurrency(total, messageCurrency)}\n\nIf you have any questions regarding the invoice, please reply to this WhatsApp message.\n\nRegards,\n${businessName}`;

  };

  const sendInvoiceToWhatsApp = async (invoiceRecord) => {

    const invoiceId = invoiceRecord?._id || invoiceRecord?.id;

    if (!invoiceId) {

      throw new Error("Invoice ID is missing.");

    }

    if (!invoiceRecord?.customerPhone && !invoice.customerPhone) {

      throw new Error("Customer WhatsApp number is missing.");

    }

    const message = buildWhatsAppMessage({

      ...invoice,

      ...(invoiceRecord || {}),

      total: invoiceRecord?.total ?? totals.grandTotal,

    });

    return api(`/api/invoices/${invoiceId}/send-whatsapp`, {

      method: "POST",

      body: JSON.stringify({

        message,

      }),

    });

  };

  const downloadInvoicePDF = async (invoiceRecord, returnToList = false) => {

    const invoiceId = invoiceRecord?._id || invoiceRecord?.id;

    if (!invoiceId) {

      throw new Error("Invoice ID is missing.");

    }

    try {

      setSaving(true);

      setError("");

      const token = getToken();

      const response = await fetch(`${API_BASE}/api/invoices/${invoiceId}/download`, {

        method: "GET",

        headers: {

          Accept: "application/pdf",

          ...(token ? { Authorization: `Bearer ${token}` } : {}),

        },

      });

      if (!response.ok) {

        const contentType = response.headers.get("content-type") || "";

        if (contentType.includes("application/json")) {

          const data = await response.json().catch(() => ({}));

          throw new Error(data.message || "Unable to download invoice PDF.");

        }

        throw new Error("Unable to download invoice PDF.");

      }

      const blob = await response.blob();

      const url = window.URL.createObjectURL(blob);

      const link = document.createElement("a");

      const filename = `${String(invoiceRecord.invoiceNumber || "invoice").replace(/[^a-zA-Z0-9_-]/g, "_")}.pdf`;

      link.href = url;

      link.download = filename;

      document.body.appendChild(link);

      link.click();

      link.remove();

      window.URL.revokeObjectURL(url);

      setSuccess("Invoice PDF downloaded.");

      if (returnToList) {

        setShowPreview(false);

        setView("list");

      }

    } catch (error) {

      setError(error.message || "Unable to download invoice PDF.");

      throw error;

    } finally {

      setSaving(false);

    }

  };

  const saveInvoice = async (downloadAfterSave = false) => {

    setError("");

    setSuccess("");

    if (!invoice.customerName.trim()) {

      setError("Please select or enter a customer.");

      return;

    }

    if (!invoice.items.length) {

      setError("Please add at least one service.");

      return;

    }

    const invalidItem = invoice.items.some(

      (item) => !item.serviceName.trim() || Number(item.cost) <= 0

    );

    if (invalidItem) {

      setError("Please complete all service details.");

      return;

    }

    try {

      setSaving(true);

      const data = await api(

        editingInvoiceId ? `/api/invoices/${editingInvoiceId}` : "/api/invoices",

        {

          method: editingInvoiceId ? "PUT" : "POST",

          body: JSON.stringify(buildPayload()),

        }

      );

      if (data.invoice) {
        const savedCustomer = {
          _id: data.invoice.customerId,
          name: data.invoice.customerName,
          email: data.invoice.customerEmail || "",
          phone: data.invoice.customerPhone || "",
          age: data.invoice.customerAge || "",
          patientId: data.invoice.patientId || "",
        };
        setEditingInvoiceId(String(data.invoice._id || data.invoice.id || ""));
        setInvoice((prev) => ({
          ...prev,
          invoiceNumber: data.invoice.invoiceNumber || prev.invoiceNumber,
          customerId: data.invoice.customerId || prev.customerId,
          patientId: data.invoice.patientId || prev.patientId,
          customerAge: data.invoice.customerAge || prev.customerAge,
        }));
        setCustomers((previous) => [
          savedCustomer,
          ...previous.filter(
            (customer) =>
              String(customer?._id || customer?.id) !==
              String(savedCustomer._id)
          ),
        ]);

        setInvoices((prev) => editingInvoiceId

          ? prev.map((item) => String(item._id || item.id) === String(editingInvoiceId) ? data.invoice : item)

          : [data.invoice, ...prev]);

      }

      if (downloadAfterSave) {

        await downloadInvoicePDF(data.invoice, true);

        return;

      }

      setSuccess(
        data.invoice?.invoiceNumber
          ? `Invoice ${data.invoice.invoiceNumber} saved successfully.`
          : "Invoice saved successfully."
      );

      setView("list");

      setShowPreview(false);

      await loadInvoices();

    } catch (error) {

      console.error("Save invoice error:", error);

      setError(error.message || "Unable to save invoice.");

    } finally {

      setSaving(false);

    }

  };

  const sendExistingInvoiceToWhatsApp = async (item) => {

    setError("");

    setSuccess("");

    try {

      setSaving(true);

      await sendInvoiceToWhatsApp(item);

      setSuccess("Invoice sent to the customer's WhatsApp as a PDF.");

      await loadInvoices();

    } catch (error) {

      console.error("Existing invoice WhatsApp error:", error);

      setError(error.message || "Unable to send invoice on WhatsApp.");

    } finally {

      setSaving(false);

    }

  };

  const deleteInvoice = async (invoiceId) => {

    if (!window.confirm("Are you sure you want to delete this invoice?")) {

      return;

    }

    try {

      await api(`/api/invoices/${invoiceId}`, {

        method: "DELETE",

      });

      setInvoices((prev) =>

        prev.filter(

          (item) => String(item._id || item.id) !== String(invoiceId)

        )

      );

    } catch (error) {

      console.error("Delete invoice error:", error);

      setError(error.message || "Unable to delete invoice.");

    }

  };

  const editInvoice = (item) => {

    setError("");

    setSuccess("");

    setShowPreview(false);

    const customerRecord = customers.find(
      (customer) =>
        String(customer?._id || customer?.id) ===
        String(item.customerId || "")
    );

    setSelectedCustomer(customerRecord || null);

    setInvoice({

      invoiceNumber: item.invoiceNumber || "",

      invoiceDate: item.invoiceDate || today(),
      countryCode: item.countryCode || getBillingCountryCode(),

      currencyCode:
        item.currencyCode ||
        getBillingCurrencyCode() ||
        COUNTRY_CURRENCY_MAP[item.countryCode || getBillingCountryCode()]?.currency ||
        "USD",

      currencySymbol: item.currencySymbol || "",

      taxType:
        item.taxType ||
        (normalizeCountryCode(item.countryCode || getBillingCountryCode()) === "IN" ? "GST" : "Tax"),

      customerId:
        item.customerId ||
        customerRecord?._id ||
        customerRecord?.id ||
        "",

      patientId: item.patientId || customerRecord?.patientId || "",

      customerName:
        item.customerName ||
        customerRecord?.name ||
        customerRecord?.fullName ||
        "",

      customerEmail: item.customerEmail || customerRecord?.email || "",

      customerPhone: item.customerPhone || customerRecord?.phone || "",

      customerAge:
        item.customerAge ||
        customerRecord?.age ||
        customerRecord?.customerAge ||
        "",

      customerAddress: item.customerAddress || "",

      paymentMode: item.paymentMode || "",

      notes: item.notes || "",

      items:

        Array.isArray(item.items) && item.items.length

          ? item.items.map((service) => ({

            id: service._id || Date.now() + Math.random(),

            serviceId: service.serviceId || "",

            serviceName: service.serviceName || service.name || "",

            cost: service.cost || "",

            gst: service.gst || 18,

          }))

          : [emptyItem()],

    });

    setCustomerQuery(item.customerName || "");

    setEditingInvoiceId(String(item._id || item.id || ""));

    setCustomerSearchOpen(false);

    setServiceSearchOpen("");

    setView("create");

  };

  const openPreview = () => {

    setError("");

    setShowPreview(true);

  };

  const printInvoice = async () => {
    const invoiceElement = pdfExportRef.current;

    if (!invoiceElement) {
      setShowPreview(true);

      setTimeout(() => {
        printInvoice();
      }, 500);

      return;
    }

    try {
      const iframe = document.createElement("iframe");

      iframe.style.position = "fixed";
      iframe.style.right = "0";
      iframe.style.bottom = "0";
      iframe.style.width = "1px";
      iframe.style.height = "1px";
      iframe.style.border = "0";
      iframe.style.opacity = "0";
      iframe.style.pointerEvents = "none";

      document.body.appendChild(iframe);

      const printDocument =
        iframe.contentDocument || iframe.contentWindow.document;

      const styles = Array.from(
        document.querySelectorAll('link[rel="stylesheet"], style')
      )
        .map((node) => {
          if (node.tagName.toLowerCase() === "link") {
            return `<link rel="stylesheet" href="${node.href}">`;
          }

          return node.outerHTML;
        })
        .join("\n");

      const invoiceHtml = invoiceElement.outerHTML;

      printDocument.open();

      printDocument.write(`
      <!DOCTYPE html>
      <html>
        <head>
          <meta charset="UTF-8">

          <title>
            ${invoice.invoiceNumber || "Invoice"}
          </title>

          ${styles}

          <style>
            @page {
              size: A4;
              margin: 0;
            }

            html,
            body {
              width: 210mm !important;
              min-height: 297mm !important;
              margin: 0 !important;
              padding: 0 !important;
              background: #ffffff !important;
            }

            body {
              -webkit-print-color-adjust: exact !important;
              print-color-adjust: exact !important;
            }

            .invoice-document {
              display: block !important;
              width: 210mm !important;
              min-height: 297mm !important;
              max-width: 210mm !important;
              margin: 0 !important;
              padding: 14mm !important;
              box-sizing: border-box !important;
              background: #ffffff !important;
              box-shadow: none !important;
              border: none !important;
              overflow: visible !important;
              visibility: visible !important;
            }

            .invoice-document * {
              visibility: visible !important;
            }

            .invoice-preview-overlay,
            .invoice-preview-modal,
            .invoice-preview-head,
            .invoice-preview-footer,
            .invoice-preview-actions {
              display: none !important;
            }

            table {
              border-collapse: collapse !important;
            }

            img {
              max-width: 100% !important;
            }

            *,
            *::before,
            *::after {
              box-sizing: border-box;
            }
          </style>
        </head>

        <body>
          ${invoiceHtml}
        </body>
      </html>
    `);

      printDocument.close();

      const waitForImages = async () => {
        const images = Array.from(printDocument.images);

        await Promise.all(
          images.map((image) => {
            if (image.complete) {
              return Promise.resolve();
            }

            return new Promise((resolve) => {
              image.onload = resolve;
              image.onerror = resolve;
            });
          })
        );
      };

      const waitForFonts = async () => {
        if (printDocument.fonts?.ready) {
          try {
            await printDocument.fonts.ready;
          } catch {
          }
        }
      };

      await waitForImages();
      await waitForFonts();
      await new Promise((resolve) => {
        setTimeout(resolve, 1000);
      });

      iframe.contentWindow.focus();

      iframe.contentWindow.print();
      setTimeout(() => {
        try {
          document.body.removeChild(iframe);
        } catch {
        }
      }, 3000);
    } catch (error) {
      console.error("Print invoice error:", error);
      setError("Unable to print invoice.");
    }
  };

  const renderInvoiceDocument = () => {

    const logo = getBusinessLogo();

    const businessName = getBusinessName();

    const businessOwner = getBusinessOwner();

    const businessAddress = getBusinessAddress();

    const businessPhone = getBusinessPhone();

    const businessEmail = getBusinessEmail();

    const businessGstin = getBusinessGstin();

    const businessPan = getBusinessPan();

    const gstRates = [...new Set(invoice.items.map((item) => Number(item.gst) || 0))];

    const taxRates = [...new Set(invoice.items.map((item) => Number(item.gst) || 0))];
    const taxLabel = getTaxLabel();
    const taxHeading =
      taxRates.length === 1
        ? `${taxLabel} (${taxRates[0]}%)`
        : taxLabel;

    return (

      <div className="invoice-document" ref={pdfExportRef}>

        <div className="invoice-document-header">

          <div className="invoice-company">

            <div className="invoice-company-logo">

              {logo ? (

                <img src={logo} alt={businessName} />

              ) : (

                <span>{businessName.charAt(0).toUpperCase()}</span>

              )}

            </div>

            <div className="invoice-company-info">

              <h2>{businessName}</h2>

              {businessOwner && <p className="invoice-owner">{businessOwner}</p>}

              {businessAddress && <p>{businessAddress}</p>}

              {businessPhone && <p>{businessPhone}</p>}

              {businessEmail && <p>{businessEmail}</p>}

              {isIndiaInvoice() && businessGstin && <p>GSTIN: {businessGstin}</p>}

              {businessPan && <p>PAN: {businessPan}</p>}

            </div>

          </div>

        </div>

        <div className="invoice-document-line" />

        <div className="invoice-document-parties">

          <div>

            <span>BILLED TO</span>

            <strong>{invoice.customerName || "—"}</strong>

            {invoice.customerAge && <p>Age: {invoice.customerAge}</p>}

            {invoice.paymentMode && <p><strong>Payment Mode: {invoice.paymentMode}</strong></p>}

            {invoice.customerPhone && <p>{invoice.customerPhone}</p>}

            {invoice.customerEmail && <p>{invoice.customerEmail}</p>}

            {invoice.customerAddress && <p>{invoice.customerAddress}</p>}

          </div>

          <div>

            <span>INVOICE DETAILS</span>

            <strong>{invoice.invoiceNumber}</strong>

            {invoice.patientId && <p>Patient ID: {invoice.patientId}</p>}

            <p>Invoice date: {formatDate(invoice.invoiceDate)}</p>

          </div>

        </div>

        <div className="invoice-document-table-wrap">

          <table className="invoice-document-table">

            <thead>

              <tr>

                <th>#</th>

                <th>DESCRIPTION OF SERVICE</th>

                <th>RATE</th>

                <th>{taxHeading}</th>

                <th>AMOUNT</th>

              </tr>

            </thead>

            <tbody>

              {invoice.items.map((item, index) => {

                const result = calculateItem(item);

                return (

                  <tr key={item.id}>

                    <td>{index + 1}</td>

                    <td>{item.serviceName || "Service"}</td>

                    <td>{formatCurrency(item.cost)}</td>

                    <td>{formatCurrency(result.gstAmount)}</td>

                    <td>{formatCurrency(result.total)}</td>

                  </tr>

                );

              })}

            </tbody>

          </table>

        </div>

        <div className="invoice-document-bottom">

          <div className="invoice-document-notes">

            {invoice.notes && (

              <>

                <span>NOTES</span>

                <p>{invoice.notes}</p>

              </>

            )}

          </div>

          <div className="invoice-document-total-box">

            <div>

              <span>Subtotal</span>

              <strong>{formatCurrency(totals.subtotal)}</strong>

            </div>

            {totals.gstAmount > 0 && (

              <div>

                <span>{getTaxLabel()}</span>

                <strong>{formatCurrency(totals.gstAmount)}</strong>

              </div>

            )}

            <div className="grand">

              <span>Grand Total</span>

              <strong>{formatCurrency(totals.grandTotal)}</strong>

            </div>

          </div>

        </div>

        <div className="invoice-document-footer">

          <strong>Thank you for your business.</strong>

          <span className="invoice-powered-brand">Powered by <b>SaleVitals</b></span>

        </div>

      </div>

    );

  };

  const renderList = () => (

    <div className="invoice-page">

      <div className="invoice-page-header">

        <div>

          <h1>Invoices</h1>

          <p>Create and manage your customer invoices.</p>

        </div>

        <button

          type="button"

          className="invoice-primary-btn"

          onClick={openCreateInvoice}

        >

          + Create Invoice

        </button>

      </div>

      <style>{`
        .invoice-dashboard-stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin:18px 0 14px}
        .invoice-stat-card{position:relative;display:flex;align-items:center;gap:12px;min-width:0;min-height:108px;padding:15px 16px;overflow:hidden;border:1px solid #e1e9f3;border-radius:13px;background:#fff;box-shadow:0 3px 12px rgba(20,54,95,.045)}
        .invoice-stat-card:after{content:"";position:absolute;width:110px;height:55px;right:-18px;bottom:-24px;border-radius:50%;opacity:.65;filter:blur(1px)}
        .invoice-stat-card.monthly-invoices{background:linear-gradient(115deg,#fff 0%,#fbf8ff 100%);border-color:#e8dcff}
        .invoice-stat-card.monthly-invoices:after{background:#eadcff}
        .invoice-stat-card.monthly-revenue{background:linear-gradient(115deg,#fff 0%,#f1fffc 100%);border-color:#d5f3eb}
        .invoice-stat-card.monthly-revenue:after{background:#c8f5ec}
        .invoice-stat-card.total-revenue{background:linear-gradient(115deg,#fff 0%,#f5fff5 100%);border-color:#d9f2dc}
        .invoice-stat-card.total-revenue:after{background:#d1f6d5}
        .invoice-stat-icon{position:relative;z-index:1;display:flex;flex:0 0 42px;width:42px;height:42px;align-items:center;justify-content:center;border-radius:13px;font-size:22px;font-weight:700}
        .invoice-stat-icon.blue{color:#2673f5;background:#e5efff}
        .invoice-stat-icon.purple{color:#7c3aed;background:#f0e7ff}
        .invoice-stat-icon.teal{color:#059b83;background:#dcfaf3}
        .invoice-stat-icon.green{color:#16a34a;background:#e2fbe5}
        .invoice-stat-copy{position:relative;z-index:1;display:flex;flex:1;flex-direction:column;min-width:0;gap:3px}
        .invoice-stat-heading{display:flex;align-items:center;justify-content:space-between;gap:5px;color:#26364d;font-size:11px;font-weight:600}
        .invoice-stat-period{padding:4px 7px;border-radius:20px;background:#eee5ff;color:#7138d5;font-size:9px;font-weight:700;white-space:nowrap}
        .monthly-revenue .invoice-stat-period{background:#d9f8f0;color:#07866f}
        .invoice-stat-copy>strong{color:#10284d;font-size:25px;line-height:1.2;overflow-wrap:anywhere}
        .invoice-stat-copy>small{color:#65758d;font-size:10px}
        .invoice-list-toolbar {
          display: grid !important;
          grid-template-columns: minmax(205px, 1.05fr) minmax(125px, .65fr) minmax(115px, .55fr) minmax(165px, .9fr) auto;
          align-items: end;
          gap: 12px;
          padding: 14px 16px !important;
          flex-wrap: nowrap !important;
          border-bottom: 1px solid #e6edf5;
        }
        .invoice-date-range-group { display: flex; flex-direction: column; gap: 5px; min-width: 0; }
        .invoice-filter-label { color: #64748b; font-size: 11px; font-weight: 600; line-height: 1.2; }
        .invoice-date-range-inputs { display: flex; align-items: center; gap: 6px; min-width: 0; }
        .invoice-date-field { display: block; min-width: 0; flex: 1; }
        .invoice-date-field input {
          display: block;
          width: 100%;
          min-width: 0;
          height: 36px;
          box-sizing: border-box;
          padding: 0 7px;
          border: 1px solid #d7e1ee;
          border-radius: 7px;
          background: #fff;
          color: #29415f;
          font: inherit;
          font-size: 11px;
        }
        .invoice-date-range-arrow { color: #8190a5; font-size: 13px; flex: 0 0 auto; }
        .invoice-date-filter {
          width: 100%;
          min-width: 0;
          height: 36px;
          padding: 0 9px;
          border: 1px solid #d7e1ee;
          border-radius: 7px;
          background: #fff;
          color: #29415f;
          font-size: 12px;
        }
        .invoice-search { width: 100% !important; min-width: 0; box-sizing: border-box; }
        .invoice-search input { width: 100%; min-width: 0; box-sizing: border-box; }
        .invoice-export-group { display: flex; align-items: center; justify-content: flex-end; gap: 7px; min-width: 0; }
        .invoice-export-btn { height: 36px; padding: 0 12px; border: 1px solid #10a66a; border-radius: 7px; color: #07945b; background: #fff; font-size: 12px; font-weight: 700; cursor: pointer; white-space: nowrap; }
        .invoice-export-btn:hover { background: #effcf5; }
        .invoice-clear-filters { height: 34px; padding: 0 9px; border: 1px solid #d7e1ee; border-radius: 7px; color: #52657e; background: #fff; cursor: pointer; white-space: nowrap; }
        .invoice-count { color: #8390a5; font-size: 10px; white-space: nowrap; }
        @media (max-width: 1200px) {
          .invoice-dashboard-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
        }
        @media (max-width: 980px) {
          .invoice-list-toolbar { grid-template-columns: repeat(2, minmax(0, 1fr)); }
          .invoice-export-group { grid-column: 1 / -1; justify-content: flex-end; }
        }
        @media (max-width: 900px) {
          .invoice-list-toolbar { grid-template-columns: repeat(2, minmax(0, 1fr)); align-items: end; }
          .invoice-search { grid-column: 1 / -1; }
          .invoice-export-group { grid-column: auto; justify-content: flex-start; flex-wrap: wrap; }
        }
        @media (max-width: 560px) {
          .invoice-dashboard-stats { grid-template-columns: 1fr; }
          .invoice-stat-card { padding: 13px 15px; }
          .invoice-stat-copy > strong { font-size: 18px; }
          .invoice-list-toolbar { grid-template-columns: 1fr; padding: 12px !important; }
          .invoice-search, .invoice-export-group { grid-column: auto; }
          .invoice-export-group { justify-content: flex-start; }
          .invoice-clear-filters { flex: 0 0 auto; }
        }
      `}</style>

      {error && <div className="invoice-alert error">{error}</div>}

      {success && <div className="invoice-alert success">{success}</div>}

      <div className="invoice-dashboard-stats">
        <div className="invoice-stat-card total-invoices">
          <div className="invoice-stat-icon blue">▤</div>
          <div className="invoice-stat-copy">
            <div className="invoice-stat-heading"><span>Total Invoices</span></div>
            <strong>{invoiceStats.count.toLocaleString("en-IN")}</strong>
            {/* <small>Invoices in selected date range</small> */}
          </div>
        </div>
        <div className="invoice-stat-card monthly-invoices">
          <div className="invoice-stat-icon purple">▦</div>
          <div className="invoice-stat-copy">
            <div className="invoice-stat-heading"><span>Monthly Invoices</span><span className="invoice-stat-period">{new Date().toLocaleDateString("en-US", { month: "long", year: "numeric" })}</span></div>
            <strong>{invoiceStats.monthlyCount.toLocaleString("en-IN")}</strong>
            {/* <small>Invoices created this month</small> */}
          </div>
        </div>
        <div className="invoice-stat-card monthly-revenue">
          <div className="invoice-stat-icon teal">₹</div>
          <div className="invoice-stat-copy">
            <div className="invoice-stat-heading"><span>Monthly Revenue</span><span className="invoice-stat-period">{new Date().toLocaleDateString("en-US", { month: "long", year: "numeric" })}</span></div>
            <strong>{formatCurrency(invoiceStats.monthlyRevenue, getBillingCurrencyCode() || "INR")}</strong>
            {/* <small>Invoice amount created this month</small> */}
          </div>
        </div>
        <div className="invoice-stat-card total-revenue">
          <div className="invoice-stat-icon green">↗</div>
          <div className="invoice-stat-copy">
            <div className="invoice-stat-heading"><span>Total Revenue</span></div>
            <strong>{formatCurrency(invoiceStats.totalRevenue, getBillingCurrencyCode() || "INR")}</strong>
            {/* <small>Total invoice amount for selected dates</small> */}
          </div>
        </div>
      </div>

      <div className="invoice-list-card">

        <div className="invoice-list-toolbar">
          <div className="invoice-date-range-group">
            <span className="invoice-filter-label">Date Range</span>
            <div className="invoice-date-range-inputs">
              <label className="invoice-date-field">
                <input type="date" value={dateFrom} max={dateTo || undefined} onChange={(event) => setDateFrom(event.target.value)} aria-label="Start date" />
              </label>
              <span className="invoice-date-range-arrow">→</span>
              <label className="invoice-date-field">
                <input type="date" value={dateTo} min={dateFrom || undefined} onChange={(event) => setDateTo(event.target.value)} aria-label="End date" />
              </label>
            </div>
          </div>
          <div className="invoice-date-range-group">
            <label className="invoice-filter-label" htmlFor="invoice-service-filter">Service</label>
            <select id="invoice-service-filter" className="invoice-date-filter" value={serviceFilter} onChange={(event) => setServiceFilter(event.target.value)} aria-label="Filter by service">
              <option value="all">All Services</option>
              {serviceOptions.map((service) => <option key={service} value={service}>{service}</option>)}
            </select>
          </div>
          <div className="invoice-date-range-group">
            <label className="invoice-filter-label" htmlFor="invoice-status-filter">Status</label>
            <select id="invoice-status-filter" className="invoice-date-filter" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} aria-label="Filter by status">
              <option value="all">All Status</option>
              {[...new Set(invoices.map((item) => String(item.paymentStatus || item.status || "Draft").trim()).filter(Boolean))].sort().map((status) => <option key={status} value={status}>{status}</option>)}
            </select>
          </div>
          <div className="invoice-search">
            <span>⌕</span>
            <input type="text" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search invoice number, patient or customer..." />
          </div>
          <div className="invoice-export-group">
            <button type="button" className="invoice-export-btn" onClick={exportInvoices}>▣ Export Excel</button>
            <button type="button" className="invoice-clear-filters" onClick={() => { setDateFrom(""); setDateTo(""); setServiceFilter("all"); setStatusFilter("all"); setSearch(""); }}>Clear</button>
            <span className="invoice-count">{filteredInvoices.length} invoices</span>
          </div>
        </div>

        <div className="invoice-table-wrap">

          <table className="invoice-table">

            <thead>

              <tr>

                <th>INVOICE NUMBER</th>

                <th>PATIENT ID</th>

                <th>CUSTOMER</th>

                <th>DATE</th>

                <th>SERVICE</th>

                <th>COST</th>

                <th>PAYMENT MODE</th>

                <th>STATUS</th>

                <th>ACTION</th>

              </tr>

            </thead>

            <tbody>

              {loading ? (

                <tr>

                  <td colSpan="9" className="invoice-empty">Loading invoices...</td>

                </tr>

              ) : filteredInvoices.length === 0 ? (

                <tr>

                  <td colSpan="9" className="invoice-empty">

                    <div className="invoice-empty-icon">₹</div>

                    <strong>No invoices found</strong>

                    <span>Create your first invoice to get started.</span>

                  </td>

                </tr>

              ) : (

                paginatedInvoices.map((item) => (

                  <tr key={item._id || item.id}>

                    <td><strong>{item.invoiceNumber}</strong></td>

                    <td><strong>{item.patientId || "-"}</strong></td>

                    <td>

                      <div className="invoice-customer">

                        <div className="invoice-avatar">

                          {(item.customerName || "C").charAt(0).toUpperCase()}

                        </div>

                        <div>

                          <strong>{item.customerName || "-"}</strong>

                          {item.customerPhone && <small>{item.customerPhone}</small>}

                        </div>

                      </div>

                    </td>

                    <td>{formatDate(item.invoiceDate || item.date)}</td>

                    <td>

                      {item.serviceName || item.items?.[0]?.serviceName || "Multiple services"}

                    </td>
                    <td>
                      <strong>
                        {formatCurrency(
                          item.total || item.grandTotal || 0,
                          "INR"
                        )}
                      </strong>
                    </td>
                    <td>

                      <span className="invoice-payment-mode">{item.paymentMode || "-"}</span>

                    </td>

                    <td>

                      <span

                        className={`invoice-status ${String(item.status || "Draft")

                          .toLowerCase()

                          .replace(/\s+/g, "-")}`}

                      >

                        {item.status || "Draft"}

                      </span>

                    </td>

                    <td>

                      <div className="invoice-actions">

                        <button
                          type="button"
                          className="invoice-icon-btn invoice-edit-btn"
                          onClick={() => editInvoice(item)}
                          title="Edit invoice"
                          aria-label="Edit invoice"
                        >
                          <svg viewBox="0 0 24 24" aria-hidden="true" className="invoice-action-svg" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 20h9" /><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L8 18l-4 1 1-4Z" /></svg>
                        </button>

                        <button
                          type="button"
                          className="invoice-icon-btn invoice-download-btn"
                          onClick={() => downloadInvoicePDF(item, true).catch(() => undefined)}
                          title="Download PDF"
                          aria-label="Download PDF"
                        >
                          <svg viewBox="0 0 24 24" aria-hidden="true" className="invoice-action-svg" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><path d="m7 10 5 5 5-5" /><path d="M12 15V3" /></svg>
                        </button>

                        <button
                          type="button"
                          className="invoice-icon-btn invoice-view-btn"
                          title="View invoice"
                          aria-label="View invoice"
                          onClick={() => {
                            setInvoice({

                              invoiceNumber: item.invoiceNumber || "",

                              invoiceDate: item.invoiceDate || today(),
                              countryCode: item.countryCode || getBillingCountryCode(),

                              currencyCode:
                                item.currencyCode ||
                                getBillingCurrencyCode() ||
                                COUNTRY_CURRENCY_MAP[item.countryCode || getBillingCountryCode()]?.currency ||
                                "USD",

                              currencySymbol: item.currencySymbol || "",

                              taxType:
                                item.taxType ||
                                (normalizeCountryCode(item.countryCode || getBillingCountryCode()) === "IN" ? "GST" : "Tax"),

                              customerId: item.customerId || "",

                              patientId: item.patientId || "",

                              customerName: item.customerName || "",

                              customerEmail: item.customerEmail || "",

                              customerPhone: item.customerPhone || "",

                              customerAge:
                                item.customerAge ||
                                customers.find(
                                  (customer) =>
                                    String(customer?._id || customer?.id) ===
                                    String(item.customerId || "")
                                )?.age ||
                                "",

                              customerAddress: item.customerAddress || "",

                              paymentMode: item.paymentMode || "",

                              notes: item.notes || "",

                              items:

                                Array.isArray(item.items) && item.items.length

                                  ? item.items.map((service) => ({

                                    id: service._id || Date.now() + Math.random(),

                                    serviceId: service.serviceId || "",

                                    serviceName: service.serviceName || service.name || "",

                                    cost: service.cost || "",

                                    gst: service.gst || 18,

                                  }))

                                  : [emptyItem()],

                            });

                            setEditingInvoiceId(String(item._id || item.id || ""));

                            setView("create");

                            setShowPreview(true);

                          }}

                        >
                          <svg viewBox="0 0 24 24" aria-hidden="true" className="invoice-action-svg" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" /></svg>
                        </button>

                        <button
                          type="button"
                          className="invoice-whatsapp-btn"
                          onClick={() => sendExistingInvoiceToWhatsApp(item)}
                          disabled={saving}
                          title="Send invoice on WhatsApp"
                        >
                          <svg viewBox="0 0 24 24" aria-hidden="true" className="invoice-whatsapp-svg" fill="currentColor"><path d="M20.52 3.48A11.8 11.8 0 0 0 12.1 0C5.55 0 .22 5.32.22 11.87c0 2.1.55 4.15 1.6 5.96L.12 24l6.33-1.66a11.9 11.9 0 0 0 5.65 1.44h.01c6.55 0 11.88-5.33 11.88-11.88 0-3.17-1.24-6.15-3.47-8.42ZM12.1 21.75h-.01a9.86 9.86 0 0 1-5.02-1.37l-.36-.21-3.76.99 1-3.66-.24-.38a9.83 9.83 0 0 1-1.51-5.25c0-5.46 4.45-9.9 9.91-9.9a9.83 9.83 0 0 1 7.01 2.9 9.83 9.83 0 0 1 2.9 7.01c0 5.46-4.45 9.9-9.92 9.9Zm5.43-7.42c-.3-.15-1.77-.87-2.05-.97-.28-.1-.47-.15-.67.15-.2.3-.77.97-.95 1.17-.17.2-.35.22-.65.07-.3-.15-1.26-.46-2.4-1.47-.89-.8-1.49-1.78-1.66-2.08-.18-.3-.02-.46.13-.61.13-.13.3-.35.45-.52.15-.18.2-.3.3-.5.1-.2.05-.37-.03-.52-.07-.15-.67-1.62-.92-2.22-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.08-.8.37-.28.3-1.04 1.02-1.04 2.49s1.07 2.88 1.22 3.08c.15.2 2.1 3.2 5.08 4.49.71.31 1.26.5 1.69.64.71.23 1.36.2 1.87.12.57-.09 1.77-.72 2.02-1.42.25-.7.25-1.3.17-1.42-.07-.13-.27-.2-.57-.35Z" /></svg>
                          <span>Send on WhatsApp</span>
                        </button>

                        <style>{`
                        .invoice-whatsapp-btn {
                          display: inline-flex;
                          align-items: center;
                          justify-content: center;
                          gap: 8px;
                          width: 210px;
                          min-width: 210px;
                          max-width: 210px;
                          min-height: 42px;
                          padding: 8px 12px;
                          box-sizing: border-box;
                          border: none;
                          border-radius: 9px;
                          background: #16a34a;
                          color: #fff;
                          font-size: 12px;
                          font-weight: 600;
                          white-space: nowrap;
                          cursor: pointer;
                          box-shadow: 0 3px 8px rgba(22, 163, 74, 0.18);
                          transition: background 0.2s ease;
                        }

                        .invoice-whatsapp-btn:hover:not(:disabled) {
                          background: #15803d;
                        }

                        .invoice-whatsapp-btn:disabled {
                          opacity: 0.6;
                          cursor: not-allowed;
                        }

                        .invoice-whatsapp-svg {
                          width: 19px;
                          height: 19px;
                          flex-shrink: 0;
                        }

                        @media (max-width: 768px) {
                          .invoice-whatsapp-btn {
                            width: 180px;
                            min-width: 180px;
                            max-width: 180px;
                            font-size: 12px;
                          }
                        }
                      `}</style>

                        <button
                          type="button"
                          className="invoice-icon-btn invoice-delete-btn"
                          onClick={() => deleteInvoice(item._id || item.id)}
                          title="Delete invoice"
                          aria-label="Delete invoice"
                        >
                          <svg viewBox="0 0 24 24" aria-hidden="true" className="invoice-action-svg" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18" /><path d="M8 6V4h8v2" /><path d="m19 6-1 14H6L5 6" /><path d="M10 11v5M14 11v5" /></svg>
                        </button>

                      </div>

                    </td>

                  </tr>

                ))

              )}

            </tbody>

          </table>

          {filteredInvoices.length > 0 && (
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16, padding: "14px 16px", borderTop: "1px solid #e7edf5", background: "#fff", flexWrap: "wrap" }}>
              <span style={{ color: "#64748b", fontSize: 13, fontWeight: 500 }}>
                Showing {paginationStart}-{paginationEnd} of {filteredInvoices.length} invoices
              </span>
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                {[
                  ["«", () => setCurrentPage(1), currentPage === 1],
                  ["‹", () => setCurrentPage((page) => Math.max(1, page - 1)), currentPage === 1],
                ].map(([label, onClick, disabled]) => (
                  <button key={label} type="button" onClick={onClick} disabled={disabled} style={{ minWidth: 34, height: 34, border: "1px solid #dbe4ef", borderRadius: 8, background: disabled ? "#f8fafc" : "#fff", color: disabled ? "#a0aec0" : "#334155", cursor: disabled ? "not-allowed" : "pointer", fontWeight: 600 }}>{label}</button>
                ))}
                {pageNumbers.map((page) => (
                  <button key={page} type="button" onClick={() => setCurrentPage(page)} style={{ minWidth: 34, height: 34, padding: "0 9px", border: page === currentPage ? "1px solid #2563eb" : "1px solid #dbe4ef", borderRadius: 8, background: page === currentPage ? "#2563eb" : "#fff", color: page === currentPage ? "#fff" : "#334155", cursor: "pointer", fontWeight: 700 }}>
                    {page}
                  </button>
                ))}
                {[
                  ["›", () => setCurrentPage((page) => Math.min(totalPages, page + 1)), currentPage === totalPages],
                  ["»", () => setCurrentPage(totalPages), currentPage === totalPages],
                ].map(([label, onClick, disabled]) => (
                  <button key={label} type="button" onClick={onClick} disabled={disabled} style={{ minWidth: 34, height: 34, border: "1px solid #dbe4ef", borderRadius: 8, background: disabled ? "#f8fafc" : "#fff", color: disabled ? "#a0aec0" : "#334155", cursor: disabled ? "not-allowed" : "pointer", fontWeight: 600 }}>{label}</button>
                ))}
              </div>
            </div>
          )}

        </div>

      </div>

    </div>

  );

  const renderCreate = () => (

    <div className="invoice-page">

      <div className="invoice-page-header">

        <div>

          <button

            type="button"

            className="invoice-back-btn"

            onClick={() => setView("list")}

          >

            ← Back to invoices

          </button>

          <h1>{editingInvoiceId ? "Edit Invoice" : "Create Invoice"}</h1>

          <p>Create a {getTaxLabel()} invoice for your customer.</p>

        </div>

        <div className="invoice-header-powered">

          <span className="invoice-powered-dot" />

          <span>Powered by <strong>SaleVitals</strong></span>

        </div>

      </div>

      {error && <div className="invoice-alert error">{error}</div>}

      {success && <div className="invoice-alert success">{success}</div>}

      <div className="invoice-create-layout">

        <div className="invoice-create-main">

          <section className="invoice-card">

            <div className="invoice-card-header">

              <h2>Invoice Details</h2>

              <span className="invoice-draft-badge">Draft</span>

            </div>

            <div className="invoice-form-grid">

              <div className="invoice-field">

                <label>Invoice Number</label>

                <input

                  type="text"

                  value={invoice.invoiceNumber || "Assigned when saved"}

                  readOnly

                />

              </div>

              <div className="invoice-field">

                <label>Invoice Date</label>

                <input

                  type="date"

                  value={invoice.invoiceDate}

                  onChange={(e) =>

                    setInvoice((prev) => ({ ...prev, invoiceDate: e.target.value }))

                  }

                />

              </div>

              <div className="invoice-field">

                <label>Patient ID</label>

                <input type="text" value={invoice.patientId || "Assigned when saved"} readOnly />

              </div>

            </div>

          </section>

          <section className="invoice-card">

            <div className="invoice-card-header">

              <h2>Billed By</h2>

            </div>

            <div className="invoice-billed-profile">

              <div className="invoice-business-logo">

                {getBusinessLogo() ? (

                  <img src={getBusinessLogo()} alt={getBusinessName()} />

                ) : (

                  <span>{getBusinessName().charAt(0).toUpperCase()}</span>

                )}

              </div>

              <div>

                <strong>{getBusinessName()}</strong>

                {getBusinessOwner() && <span>{getBusinessOwner()}</span>}

                {getBusinessAddress() && <span>{getBusinessAddress()}</span>}

                {getBusinessPhone() && <span>{getBusinessPhone()}</span>}

                {getBusinessEmail() && <span>{getBusinessEmail()}</span>}

                {isIndiaInvoice() && getBusinessGstin() && <span>GSTIN: {getBusinessGstin()}</span>}

                {getBusinessPan() && <span>PAN: {getBusinessPan()}</span>}

              </div>

            </div>

          </section>

          <section className="invoice-card">

            <div className="invoice-card-header">

              <div>

                <h2>Billed To</h2>

                <p>Select an existing customer or enter customer details.</p>

              </div>

            </div>

            <div className="invoice-form-grid">

              <div className="invoice-field invoice-field-full">

                <label>Customer</label>

                <div

                  className="invoice-search-control"

                  onBlur={() =>

                    setTimeout(() => setCustomerSearchOpen(false), 150)

                  }

                >

                  <input

                    className="invoice-customer-search-input"

                    type="text"

                    value={customerQuery}

                    onFocus={() => setCustomerSearchOpen(true)}

                    onChange={(e) => handleCustomerInput(e.target.value)}

                    placeholder="Search customer by name, phone or email"

                    autoComplete="off"

                  />

                  {customerSearchOpen && (

                    <div className="invoice-search-menu">

                      {(() => {

                        const query = customerQuery.trim().toLowerCase();

                        const matches = customers

                          .filter((customer) => {

                            const name =

                              customer?.name ||

                              customer?.fullName ||

                              customer?.patientName ||

                              "";

                            const phone = customer?.phone || "";

                            const email = customer?.email || "";

                            return (

                              !query ||

                              String(name).toLowerCase().includes(query) ||

                              String(phone).toLowerCase().includes(query) ||

                              String(email).toLowerCase().includes(query)

                            );

                          })

                          .slice(0, 8);

                        return (

                          <>

                            {matches.map((customer) => {

                              const name =

                                customer?.name ||

                                customer?.fullName ||

                                customer?.patientName ||

                                "Unnamed customer";

                              return (

                                <button

                                  type="button"

                                  className="invoice-search-option"

                                  key={customer._id || customer.id}

                                  onMouseDown={(e) => e.preventDefault()}

                                  onClick={() => selectCustomer(customer)}

                                >

                                  <div className="invoice-search-option-content">

                                    <strong>{name}</strong>

                                    <span>

                                      {customer.phone || customer.email || "Customer"}

                                    </span>

                                  </div>

                                </button>

                              );

                            })}

                            {query && !matches.some((customer) => {

                              const name =

                                customer?.name ||

                                customer?.fullName ||

                                customer?.patientName ||

                                "";

                              return name.trim().toLowerCase() === query;

                            }) && (

                                <button

                                  type="button"

                                  className="invoice-search-add"

                                  disabled={addingCustomer}

                                  onMouseDown={(e) => e.preventDefault()}

                                  onClick={addNewCustomer}

                                >

                                  <span className="invoice-search-add-icon">+</span>

                                  <div className="invoice-search-add-content">

                                    <strong>

                                      {addingCustomer

                                        ? "Adding customer..."

                                        : `Add "${customerQuery.trim()}"`}

                                    </strong>

                                    <small>Save as a new customer</small>

                                  </div>

                                </button>

                              )}

                            {!matches.length && !query && (

                              <div className="invoice-search-empty">

                                Search for a customer by name, phone or email.

                              </div>

                            )}

                          </>

                        );

                      })()}

                    </div>

                  )}

                </div>

              </div>

              <div className="invoice-field">

                <label>Payment Mode</label>

                <select

                  value={invoice.paymentMode}

                  onChange={(e) => setInvoice((prev) => ({ ...prev, paymentMode: e.target.value }))}

                >

                  <option value="">Select payment mode</option>

                  <option value="Credit Card">Credit Card</option>

                  <option value="Debit Card">Debit Card</option>

                  <option value="Cash">Cash</option>

                  <option value="UPI">UPI</option>

                  <option value="Bank Transfer">Bank Transfer</option>

                  <option value="Finance (EMI)">Finance (EMI)</option>

                </select>

              </div>

              <div className="invoice-field">

                <label>Phone Number</label>

                <input

                  type="text"

                  value={invoice.customerPhone}

                  onChange={(e) => updateCustomerField("customerPhone", e.target.value)}

                  placeholder="Enter phone number"

                />

              </div>

              <div className="invoice-field">

                <label>Email</label>

                <input

                  type="email"

                  value={invoice.customerEmail}

                  onChange={(e) => updateCustomerField("customerEmail", e.target.value)}

                  placeholder="Enter email"

                />

              </div>

              <div className="invoice-field">

                <label>Patient Age</label>

                <input

                  type="number"

                  min="0"

                  value={invoice.customerAge}

                  onChange={(e) => updateCustomerField("customerAge", e.target.value)}

                  placeholder="Enter age"

                />

              </div>

              <div className="invoice-field invoice-field-full">

                <label>Address</label>

                <input

                  type="text"

                  value={invoice.customerAddress}

                  onChange={(e) => updateCustomerField("customerAddress", e.target.value)}

                  placeholder="Enter address"

                />

              </div>

            </div>

          </section>

          <section className="invoice-card">

            <div className="invoice-card-header">

              <div>

                <h2>Services & Items</h2>

                <p>{getTaxLabel()} is included in the entered cost.</p>

              </div>

              <button

                type="button"

                className="invoice-add-item-btn"

                onClick={addItem}

              >

                + Add item

              </button>

            </div>

            <div className="invoice-items invoice-items-no-qty">

              <div className="invoice-item-head">

                <span>SERVICE</span>

                <span>COST</span>

                <span>{getTaxLabel()}</span>

                <span>AMOUNT</span>

                <span />

              </div>

              {invoice.items.map((item) => (

                <div className="invoice-item-row invoice-item-row-no-qty" key={item.id}>

                  <div

                    className="invoice-service-control invoice-search-control"

                    onBlur={() =>

                      setTimeout(() => {

                        if (serviceSearchOpen === item.id) {

                          setServiceSearchOpen("");

                        }

                      }, 150)

                    }

                  >

                    <input

                      className="invoice-service-search-input"

                      type="text"

                      value={item.serviceName}

                      onFocus={() => setServiceSearchOpen(item.id)}

                      onChange={(e) => handleServiceInput(item.id, e.target.value)}

                      placeholder="Search service or enter new service"

                      autoComplete="off"

                    />

                    {serviceSearchOpen === item.id && (

                      <div className="invoice-search-menu invoice-service-menu">

                        {(() => {

                          const query = String(item.serviceName || "")

                            .trim()

                            .toLowerCase();

                          const matches = services

                            .filter((service) => {

                              const name =

                                service?.name ||

                                service?.title ||

                                service?.serviceName ||

                                "";

                              return (

                                !query ||

                                String(name).toLowerCase().includes(query)

                              );

                            })

                            .slice(0, 8);

                          return (

                            <>

                              {matches.map((service) => {

                                const name =

                                  service?.name ||

                                  service?.title ||

                                  service?.serviceName ||

                                  "Service";

                                return (

                                  <button

                                    type="button"

                                    className="invoice-search-option"

                                    key={service._id || service.id}

                                    onMouseDown={(e) => e.preventDefault()}

                                    onClick={() =>

                                      selectExistingService(item.id, service)

                                    }

                                  >

                                    <div className="invoice-search-option-content">

                                      <strong>{name}</strong>

                                      <span>

                                        {formatCurrency(

                                          service?.cost ??

                                          service?.price ??

                                          service?.amount ??

                                          0

                                        )}

                                      </span>

                                    </div>

                                  </button>

                                );

                              })}

                              {query && !matches.some((service) => {

                                const name =

                                  service?.name ||

                                  service?.title ||

                                  service?.serviceName ||

                                  "";

                                return name.trim().toLowerCase() === query;

                              }) && (

                                  <button

                                    type="button"

                                    className="invoice-search-add"

                                    onMouseDown={(e) => e.preventDefault()}

                                    onClick={() => addCustomService(item.id)}

                                  >

                                    <span className="invoice-search-add-icon">+</span>

                                    <div className="invoice-search-add-content">

                                      <strong>

                                        Add "{item.serviceName.trim()}"

                                      </strong>

                                      <small>Use as a custom service</small>

                                    </div>

                                  </button>

                                )}

                              {!matches.length && !query && (

                                <div className="invoice-search-empty">

                                  Search for a service or type a new one.

                                </div>

                              )}

                            </>

                          );

                        })()}

                      </div>

                    )}

                  </div>

                  <input

                    className="invoice-cost-input"

                    type="number"

                    min="0"

                    step="0.01"

                    value={item.cost}

                    onChange={(e) => updateItem(item.id, "cost", e.target.value)}

                    placeholder="0.00"

                  />

                  <div className="invoice-tax-control">
                    {item.customTax ? (
                      <div className="invoice-custom-tax-input">
                        <input
                          className="invoice-gst-input"
                          type="number"
                          min="0"
                          max="100"
                          step="0.01"
                          value={item.gst ?? ""}
                          autoFocus
                          placeholder="0"
                          aria-label={`Custom ${getTaxLabel()} percentage`}
                          onChange={(e) => {
                            const value = e.target.value;

                            if (
                              value === "" ||
                              (Number(value) >= 0 && Number(value) <= 100)
                            ) {
                              updateItem(item.id, "gst", value);
                            }
                          }}
                        />

                        <span className="invoice-custom-tax-label">
                          % {getTaxLabel()}
                        </span>

                        <button
                          type="button"
                          className="invoice-custom-tax-back"
                          title="Select tax rate"
                          onClick={() => {
                            setInvoice((prev) => ({
                              ...prev,
                              items: prev.items.map((row) =>
                                row.id === item.id
                                  ? {
                                    ...row,
                                    customTax: false,
                                    gst: "0",
                                  }
                                  : row
                              ),
                            }));
                          }}
                        >
                          ▾
                        </button>
                      </div>
                    ) : (
                      <select
                        className="invoice-gst-input"
                        value={
                          [0, 5, 12, 18, 28].includes(Number(item.gst))
                            ? String(item.gst)
                            : "custom"
                        }
                        onChange={(e) => {
                          const value = e.target.value;

                          if (value === "custom") {
                            setInvoice((prev) => ({
                              ...prev,
                              items: prev.items.map((row) =>
                                row.id === item.id
                                  ? {
                                    ...row,
                                    customTax: true,
                                    gst: "",
                                  }
                                  : row
                              ),
                            }));

                            return;
                          }

                          setInvoice((prev) => ({
                            ...prev,
                            items: prev.items.map((row) =>
                              row.id === item.id
                                ? {
                                  ...row,
                                  gst: value,
                                  customTax: false,
                                }
                                : row
                            ),
                          }));
                        }}
                      >
                        <option value="0">0% {getTaxLabel()}</option>
                        <option value="5">5% {getTaxLabel()}</option>
                        <option value="12">12% {getTaxLabel()}</option>
                        <option value="18">18% {getTaxLabel()}</option>
                        <option value="28">28% {getTaxLabel()}</option>
                        <option value="custom">Custom %</option>
                      </select>
                    )}
                  </div>

                  <strong className="invoice-item-total">

                    {formatCurrency(calculateItem(item).total)}

                  </strong>

                  <button

                    type="button"

                    className="invoice-remove-item"

                    onClick={() => removeItem(item.id)}

                    disabled={invoice.items.length === 1}

                    title="Remove item"

                  >

                    ×

                  </button>

                </div>

              ))}

            </div>

            <div className="invoice-bottom-area">

              <div className="invoice-notes">

                <label>Notes for customer</label>

                <textarea

                  rows="4"

                  value={invoice.notes}

                  onChange={(e) => setInvoice((prev) => ({ ...prev, notes: e.target.value }))}

                  placeholder="Add a note for your customer..."

                />

              </div>

              <div className="invoice-calculation">

                <div>

                  <span>Subtotal</span>

                  <strong>{formatCurrency(totals.subtotal)}</strong>

                </div>

                {totals.gstAmount > 0 && (

                  <div>

                    <span>{getTaxLabel()}</span>

                    <strong>{formatCurrency(totals.gstAmount)}</strong>

                  </div>

                )}

                <div className="invoice-grand-total">

                  <span>Grand Total</span>

                  <strong>{formatCurrency(totals.grandTotal)}</strong>

                </div>

              </div>

            </div>

          </section>

        </div>

        <aside className="invoice-create-sidebar">

          <div className="invoice-card invoice-actions-card">

            <h2>Actions</h2>
            <button
              type="button"

              className="invoice-send-btn"

              onClick={() => saveInvoice(false)}

              disabled={saving}

            >

              {saving ? "Saving..." : "Save Invoice"}

            </button>

            <button

              type="button"

              className="invoice-outline-action"

              onClick={openPreview}

            >

              ◉ Preview invoice

            </button>

            <button

              type="button"

              className="invoice-outline-action"

              onClick={() => saveInvoice(true)}

              disabled={saving}

            >

              ↓ Download PDF

            </button>

            <button

              type="button"

              className="invoice-outline-action"

              onClick={printInvoice}

            >

              ⎙ Print

            </button>

            {editingInvoiceId && (
              <button
                type="button"
                className="invoice-edit-whatsapp-btn"
                onClick={() => {
                  const currentInvoice = invoices.find(
                    (item) =>
                      String(item._id || item.id) ===
                      String(editingInvoiceId)
                  );

                  if (currentInvoice) {
                    sendExistingInvoiceToWhatsApp(currentInvoice);
                  }
                }}
                disabled={saving}
                title="Send invoice on WhatsApp"
              >
                <svg viewBox="0 0 24 24" aria-hidden="true" className="invoice-whatsapp-svg" fill="currentColor"><path d="M20.52 3.48A11.8 11.8 0 0 0 12.1 0C5.55 0 .22 5.32.22 11.87c0 2.1.55 4.15 1.6 5.96L.12 24l6.33-1.66a11.9 11.9 0 0 0 5.65 1.44h.01c6.55 0 11.88-5.33 11.88-11.88 0-3.17-1.24-6.15-3.47-8.42ZM12.1 21.75h-.01a9.86 9.86 0 0 1-5.02-1.37l-.36-.21-3.76.99 1-3.66-.24-.38a9.83 9.83 0 0 1-1.51-5.25c0-5.46 4.45-9.9 9.91-9.9a9.83 9.83 0 0 1 7.01 2.9 9.83 9.83 0 0 1 2.9 7.01c0 5.46-4.45 9.9-9.92 9.9Zm5.43-7.42c-.3-.15-1.77-.87-2.05-.97-.28-.1-.47-.15-.67.15-.2.3-.77.97-.95 1.17-.17.2-.35.22-.65.07-.3-.15-1.26-.46-2.4-1.47-.89-.8-1.49-1.78-1.66-2.08-.18-.3-.02-.46.13-.61.13-.13.3-.35.45-.52.15-.18.2-.3.3-.5.1-.2.05-.37-.03-.52-.07-.15-.67-1.62-.92-2.22-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.08-.8.37-.28.3-1.04 1.02-1.04 2.49s1.07 2.88 1.22 3.08c.15.2 2.1 3.2 5.08 4.49.71.31 1.26.5 1.69.64.71.23 1.36.2 1.87.12.57-.09 1.77-.72 2.02-1.42.25-.7.25-1.3.17-1.42-.07-.13-.27-.2-.57-.35Z" /></svg>
                <span>
                  {saving ? "Sending..." : "Send on WhatsApp"}
                </span>
              </button>
            )}
          </div>

          <div className="invoice-card invoice-summary-card">

            <h2>Invoice Summary</h2>

            <div>

              <span>Invoice Number</span>

              <strong>{invoice.invoiceNumber}</strong>

            </div>

            <div>

              <span>Patient ID</span>

              <strong>{invoice.patientId || "Assigned when saved"}</strong>

            </div>

            <div>

              <span>Invoice Date</span>

              <strong>{formatDate(invoice.invoiceDate)}</strong>

            </div>

            <div>

              <span>Customer</span>

              <strong>{invoice.customerName || "Not selected"}</strong>

            </div>

            <div>

              <span>Payment Mode</span>

              <strong>{invoice.paymentMode || "Not selected"}</strong>

            </div>

            <div>

              <span>Total</span>

              <strong>{formatCurrency(totals.grandTotal)}</strong>

            </div>

          </div>

        </aside>

      </div>

      {showPreview && (

        <div

          className="invoice-preview-overlay"

          onMouseDown={(event) => {

            if (event.target === event.currentTarget) {

              setShowPreview(false);

            }

          }}

        >

          <div className="invoice-preview-modal">

            <div className="invoice-preview-head">

              <div>

                <strong>Invoice preview</strong>

                <span>This is exactly what the customer receives</span>

              </div>

              <div className="invoice-preview-head-actions">

                <button

                  type="button"

                  className="invoice-whatsapp-btn invoice-preview-whatsapp-btn"

                  onClick={() =>

                    sendInvoiceToWhatsApp(invoice)

                      .then(() =>

                        setSuccess(

                          "Invoice sent to the customer's WhatsApp as a PDF."

                        )

                      )

                      .catch((error) =>

                        setError(

                          error.message ||

                          "Unable to send invoice on WhatsApp."

                        )

                      )

                  }

                  disabled={saving}

                >

                  <svg viewBox="0 0 24 24" aria-hidden="true" className="invoice-whatsapp-svg" fill="currentColor"><path d="M20.52 3.48A11.8 11.8 0 0 0 12.1 0C5.55 0 .22 5.32.22 11.87c0 2.1.55 4.15 1.6 5.96L.12 24l6.33-1.66a11.9 11.9 0 0 0 5.65 1.44h.01c6.55 0 11.88-5.33 11.88-11.88 0-3.17-1.24-6.15-3.47-8.42ZM12.1 21.75h-.01a9.86 9.86 0 0 1-5.02-1.37l-.36-.21-3.76.99 1-3.66-.24-.38a9.83 9.83 0 0 1-1.51-5.25c0-5.46 4.45-9.9 9.91-9.9a9.83 9.83 0 0 1 7.01 2.9 9.83 9.83 0 0 1 2.9 7.01c0 5.46-4.45 9.9-9.92 9.9Zm5.43-7.42c-.3-.15-1.77-.87-2.05-.97-.28-.1-.47-.15-.67.15-.2.3-.77.97-.95 1.17-.17.2-.35.22-.65.07-.3-.15-1.26-.46-2.4-1.47-.89-.8-1.49-1.78-1.66-2.08-.18-.3-.02-.46.13-.61.13-.13.3-.35.45-.52.15-.18.2-.3.3-.5.1-.2.05-.37-.03-.52-.07-.15-.67-1.62-.92-2.22-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.08-.8.37-.28.3-1.04 1.02-1.04 2.49s1.07 2.88 1.22 3.08c.15.2 2.1 3.2 5.08 4.49.71.31 1.26.5 1.69.64.71.23 1.36.2 1.87.12.57-.09 1.77-.72 2.02-1.42.25-.7.25-1.3.17-1.42-.07-.13-.27-.2-.57-.35Z" /></svg>
                  <span>Send on WhatsApp</span>

                </button>

                <button

                  type="button"

                  onClick={() => setShowPreview(false)}

                >

                  ×

                </button>

              </div>

            </div>

            <div className="invoice-preview-scroll">
              {renderInvoiceDocument()}
            </div>

            <div className="invoice-preview-footer">
              <button type="button" className="invoice-secondary-btn" onClick={() => setShowPreview(false)}>
                Close
              </button>

            </div>

          </div>

        </div>

      )}

    </div>

  );

  return view === "create" ? renderCreate() : renderList();
}
