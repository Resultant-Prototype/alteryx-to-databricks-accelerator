// =============================================================
// SAP FIELD GLOSSARY
// Human-readable descriptions for SAP technical field names.
// Used to enrich column COMMENT metadata in Unity Catalog and
// Snowflake — enabling Genie semantic queries with zero manual
// metadata configuration.
//
// Coverage: ~200 standard SAP fields from the SD, MM, FI, CO,
// WM, LE, and CA module data dictionaries.
//
// SAP table context is noted inline for disambiguation:
//   SD  = Sales & Distribution
//   MM  = Materials Management
//   LE  = Logistics Execution / Shipping
//   FI  = Financial Accounting
//   CO  = Controlling
//   CA  = Classification / Batch Management
//   PP  = Production Planning
//   WM  = Warehouse Management
//
// Usage:
//   lookupSapField('VBELN')  → 'SAP SD: Sales document number (order ID)'
//   lookupSapField('FOO')    → null  (no entry → fall back to generic comment)
//
// © 2025 Resultant. All rights reserved.
// =============================================================

const SAP_FIELD_GLOSSARY = {

  // ─────────────────────────────────────────────────────────────
  // CROSS-MODULE / GENERAL (appear in nearly every SAP table)
  // ─────────────────────────────────────────────────────────────
  MANDT:    'SAP: Client (mandant) — tenant identifier in multi-client landscape',
  BUKRS:    'SAP FI: Company code',
  WERKS:    'SAP: Plant code (production/storage facility)',
  LGORT:    'SAP MM/WM: Storage location within a plant',
  KOSTL:    'SAP CO: Cost center',
  AUFNR:    'SAP CO/PP: Order number (production or internal order)',
  LAND1:    'SAP: Country key (ISO 2-letter, e.g. US, DE)',
  REGIO:    'SAP: Region (state or province) within country',
  GSBER:    'SAP FI: Business area',
  PRCTR:    'SAP CO: Profit center',
  KOKRS:    'SAP CO: Controlling area',
  SPRAS:    'SAP: Language key (e.g. E = English, D = German)',
  GJAHR:    'SAP FI: Fiscal year',
  MONAT:    'SAP FI: Fiscal posting period (month, 1–16)',
  BUDAT:    'SAP FI: Posting date in the ledger',
  BLDAT:    'SAP FI/MM: Document date (invoice date or goods issue date)',
  ERDAT:    'SAP: Record creation date (YYYYMMDD)',
  ERNAM:    'SAP: Created by — user ID of record creator',
  ERZET:    'SAP: Record creation time (HHMMSS)',
  AEDAT:    'SAP: Last changed date',
  AENAM:    'SAP: Last changed by — user ID',
  NAME1:    'SAP: Name 1 of customer, vendor, or business partner (primary name)',
  NAME2:    'SAP: Name 2 of customer or vendor (secondary name / continuation)',
  ORT01:    'SAP: City name of customer or vendor address',
  LOEKZ:    'SAP: Deletion flag / indicator (item or header)',
  LVORM:    'SAP MM: Deletion flag at plant level for material',

  // ─────────────────────────────────────────────────────────────
  // MATERIAL MASTER (MARA, MARC, MAKT)
  // ─────────────────────────────────────────────────────────────
  MATNR:    'SAP MM: Material number (unique material identifier)',
  MAKTX:    'SAP MM: Material description / short text (MAKT table)',
  MTART:    'SAP MM: Material type (e.g. FERT = finished good, ROH = raw material)',
  MATKL:    'SAP MM: Material group / product category',
  MEINS:    'SAP MM: Base unit of measure (e.g. EA, KG, L, M)',
  MEINH:    'SAP MM: Unit of measure for alternative quantity',
  BRGEW:    'SAP MM: Gross weight of material',
  NTGEW:    'SAP MM: Net weight of material',
  GEWEI:    'SAP MM: Weight unit (e.g. KG, LB)',
  VOLUM:    'SAP MM: Volume of material',
  VOLEH:    'SAP MM: Volume unit (e.g. L, GAL)',
  BISMT:    'SAP MM: Old (legacy) material number',
  MBRSH:    'SAP MM: Industry sector for material',
  WGBEZ:    'SAP MM: Material group description',
  FERTH:    'SAP MM/PP: Manufacturer part number',
  EXTI1:    'SAP MM: External material group / commodity code (field 1)',
  MEINH_ALT:'SAP MM: Alternative unit of measure',
  UMREN:    'SAP MM: Denominator for conversion of alternative unit to base unit',
  UMREZ:    'SAP MM: Numerator for conversion of alternative unit to base unit',

  // MARC (Material at Plant level)
  EISBE:    'SAP MM: Safety stock quantity (minimum stock level)',
  LGFSB:    'SAP MM/WM: Default storage location for external procurement',
  DLINL:    'SAP MM: In-house production time (days)',
  PPRDL:    'SAP MM: Planned delivery time for external procurement (days)',
  PPRDV:    'SAP MM: GR (goods receipt) processing time (days)',
  DISKZ:    'SAP MM: MRP type / consumption-based planning indicator',
  RESWK:    'SAP MM: Supplying plant for stock transfer orders',

  // ─────────────────────────────────────────────────────────────
  // STOCK / INVENTORY (MARD, MARDH, MBEW)
  // ─────────────────────────────────────────────────────────────
  LABST:    'SAP MM: Unrestricted-use stock quantity',
  UMLME:    'SAP MM: Stock in transfer (in transit between plants/locations)',
  INSME:    'SAP MM: Stock in quality inspection',
  EINME:    'SAP MM: Restricted-use stock quantity',
  AUSME:    'SAP MM: Stock committed for production orders',
  SPEME:    'SAP MM: Blocked stock quantity',
  RETME:    'SAP MM: Blocked stock returns quantity',
  LFGJA:    'SAP MM: Fiscal year of last goods movement (MARD/MARDH)',
  LFMON:    'SAP MM: Period (month) of last goods movement (MARD/MARDH)',
  LBKUM:    'SAP MM: Valuated unrestricted stock quantity (MBEW)',
  SALK3:    'SAP MM: Value of stock at moving average price (MBEW)',
  SALKV:    'SAP MM: Value of stock at sales price (MBEW)',
  VERPR:    'SAP MM: Moving average price / periodic unit price',
  STPRS:    'SAP MM: Standard price for material valuation',
  VPLPR:    'SAP MM: Planned price 1 (for cost estimate comparison)',
  VPRSV:    'SAP MM: Price control indicator (S = standard, V = moving average)',
  BWKEY:    'SAP MM: Valuation area (usually = plant)',
  OMENG:    'SAP MM: Total goods receipts quantity (cumulative)',
  WEMNG:    'SAP MM: Goods-receipt quantity for purchase order item',
  ENMNG:    'SAP MM: Quantity still to be delivered (open PO quantity)',

  // ─────────────────────────────────────────────────────────────
  // PURCHASING (EKKO, EKPO, EKET, EKES)
  // ─────────────────────────────────────────────────────────────
  EBELN:    'SAP MM: Purchase order number',
  EBELP:    'SAP MM: Purchase order item number',
  EKORG:    'SAP MM: Purchasing organization',
  EKGRP:    'SAP MM: Purchasing group (buyer group)',
  BSART:    'SAP MM: Purchase order type (e.g. NB = standard PO, UB = stock transfer)',
  LIFNR:    'SAP MM/FI: Vendor (supplier) number',
  BEDAT:    'SAP MM: Purchase order creation date',
  NETPR:    'SAP MM: Net price in purchasing document',
  PEINH:    'SAP MM: Price unit quantity (quantity to which price applies)',
  BPRME:    'SAP MM: Order price unit of measure',
  MENGE:    'SAP MM: Ordered quantity (PO quantity)',
  KTMNG:    'SAP MM: Target quantity in outline agreement / contract',
  KONNR:    'SAP MM: Number of outline agreement (contract or scheduling agreement)',
  KTPNR:    'SAP MM: Outline agreement item number',
  LOEKZ_PO: 'SAP MM: Deletion indicator for purchase order item',
  ELIKZ:    'SAP MM: Delivery completed indicator (final delivery flag)',

  // EKET (Scheduling Agreement / Delivery Schedule)
  EINDT:    'SAP MM: Schedule line delivery date (requested delivery date)',
  BDART:    'SAP MM: Schedule line category (e.g. forecast vs. firm requirement)',
  BDMNG:    'SAP MM: Scheduled delivery quantity for schedule line',
  BDTER:    'SAP MM: Delivery date for requirement (MRP)',
  MBDAT:    'SAP MM: Goods receipt date (actual date of delivery)',

  // ─────────────────────────────────────────────────────────────
  // INVOICE VERIFICATION (RBKP, RSEG)
  // ─────────────────────────────────────────────────────────────
  BELNR:    'SAP FI/MM: Accounting or logistics document number',
  GJAHR_FI: 'SAP FI: Fiscal year of accounting document',
  WRBTR:    'SAP FI: Amount in document currency',
  SHKZG:    'SAP FI: Debit/credit indicator (S = debit, H = credit)',
  SIGNI:    'SAP FI: Sign indicator or external reference',

  // ─────────────────────────────────────────────────────────────
  // SALES DOCUMENT HEADER (VBAK)
  // ─────────────────────────────────────────────────────────────
  VBELN:    'SAP SD: Sales document number (order, quotation, or contract ID)',
  AUART:    'SAP SD: Sales document type (e.g. OR = standard order, QT = quotation)',
  VKORG:    'SAP SD: Sales organization',
  VTWEG:    'SAP SD: Distribution channel',
  SPART:    'SAP SD: Division (product line)',
  VKBUR:    'SAP SD: Sales office',
  VKGRP:    'SAP SD: Sales group',
  AUDAT:    'SAP SD: Sales order creation date',
  ANGDT:    'SAP SD: Quotation valid-from date',
  BNDDT:    'SAP SD: Quotation valid-to (binding) date',
  BSTNK:    'SAP SD: Customer purchase order number (external PO reference)',
  BSTKD:    'SAP SD: Customer purchase order date',
  KUNNR:    'SAP SD/FI: Customer number (sold-to party)',
  KUNAG:    'SAP SD: Sold-to party number (ordering customer)',
  KUNWE:    'SAP SD: Ship-to party number',
  KUNRG:    'SAP SD: Payer number (responsible for payment)',
  KUNRE:    'SAP SD: Invoice recipient number',
  INCO1:    'SAP SD: Incoterms part 1 (e.g. FOB, CIF, EXW)',
  INCO2:    'SAP SD: Incoterms location — city or port (part 2)',
  KDGRP:    'SAP SD: Customer group',
  BZIRK:    'SAP SD: Sales district / territory',
  WAERK:    'SAP SD: Document currency key (ISO code, e.g. USD, EUR)',
  VBTYP:    'SAP SD: Sales document category (C = order, B = quotation, J = delivery)',

  // ─────────────────────────────────────────────────────────────
  // SALES DOCUMENT ITEM (VBAP)
  // ─────────────────────────────────────────────────────────────
  POSNR:    'SAP SD: Line item number within sales or delivery document',
  PSTYV:    'SAP SD: Sales document item category (e.g. TAN, TANN)',
  UEPOS:    'SAP SD: Higher-level item number (for BOM sub-items)',
  ARKTX:    'SAP SD: Short text of sales order item (item description)',
  KDMAT:    'SAP SD: Customer material number (customer-facing material ID)',
  KWMENG:   'SAP SD: Cumulative confirmed order quantity',
  WMENG:    'SAP SD: Confirmed quantity for a schedule line',
  BMENG:    'SAP SD: Confirmed quantity (confirmed by MRP)',
  NETWR:    'SAP SD: Net value of the item in document currency',
  KZWI1:    'SAP SD: Pricing subtotal 1 — condition subtotal (configurable per client)',
  KZWI2:    'SAP SD: Pricing subtotal 2 — condition subtotal (configurable per client)',
  KZWI3:    'SAP SD: Pricing subtotal 3 — condition subtotal (configurable per client)',
  KZWI4:    'SAP SD: Pricing subtotal 4 — condition subtotal (configurable per client)',
  KZWI5:    'SAP SD: Pricing subtotal 5 — condition subtotal (configurable per client)',
  KZWI6:    'SAP SD: Pricing subtotal 6 — condition subtotal (configurable per client)',
  MWSBP:    'SAP SD: Tax amount in document currency',
  ABGRU:    'SAP SD: Reason for rejection (quotation or order item rejection code)',
  FAKSP:    'SAP SD: Billing block indicator',
  LIFSK:    'SAP SD: Delivery block reason',
  LPRIO:    'SAP SD: Delivery priority',
  PRODH:    'SAP SD: Product hierarchy code',
  MVGR1:    'SAP SD: Material group 1 (pricing/reporting grouping)',
  MVGR2:    'SAP SD: Material group 2 (pricing/reporting grouping)',
  KONDM:    'SAP SD: Material pricing group',
  KTGRM:    'SAP SD: Account assignment group for material (revenue account determination)',
  PERNR:    'SAP HCM/SD: Personnel number (employee responsible / CSR ID)',
  ERNAM_SD: 'SAP SD: Created by — sales rep user ID',
  KOMKZ:    'SAP SD: Communication type or incompletion log key',
  KONZS:    'SAP SD: Cumulative confirmed quantity (schedule lines)',

  // ─────────────────────────────────────────────────────────────
  // SALES SCHEDULE LINES (VBEP)
  // ─────────────────────────────────────────────────────────────
  EDATU:    'SAP SD: Schedule line delivery date (requested date from customer)',
  WMENG_EP: 'SAP SD: Confirmed quantity on schedule line',

  // ─────────────────────────────────────────────────────────────
  // PARTNER FUNCTIONS (VBPA)
  // ─────────────────────────────────────────────────────────────
  PARVW:    'SAP SD: Partner function role (e.g. AG = sold-to, WE = ship-to, RE = invoice, RG = payer)',
  KOSTA:    'SAP SD: Partner cost center (from partner function assignment)',
  KOSTK:    'SAP SD: Contact person at partner (commission recipient)',
  CUOBJ:    'SAP CA: Configuration object number (variant configuration)',
  KMAT:     'SAP CA: Configurable material indicator',

  // ─────────────────────────────────────────────────────────────
  // DELIVERY HEADER (LIKP) & ITEM (LIPS)
  // ─────────────────────────────────────────────────────────────
  VSTEL:    'SAP LE: Shipping point (origin of shipment)',
  ROUTE:    'SAP LE: Shipping route code',
  TRAID:    'SAP LE: Means of transport ID (vehicle, trailer, or container ID)',
  TRATY:    'SAP LE: Means of transport type',
  TDLNR:    'SAP LE: Forwarding agent / carrier number',
  WADAT:    'SAP LE: Planned goods issue date (scheduled ship date)',
  WADAT_IST:'SAP LE: Actual goods issue date (actual ship date)',
  LFIMG:    'SAP LE: Actual delivery quantity (in sales unit)',
  LGMNG:    'SAP LE: Delivery quantity in storage unit of measure',
  WBSTK:    'SAP LE: Overall goods movement status of delivery',
  VGBEL:    'SAP SD/LE: Reference document number (preceding document, e.g. order for delivery)',
  VGPOS:    'SAP SD/LE: Reference item number in preceding document',
  ANZPK:    'SAP LE: Number of packages in delivery',
  LFART:    'SAP LE: Delivery type (e.g. LF = outbound, LR = returns)',
  KOMKZ_DEL:'SAP LE: Communication / incompletion key on delivery',
  EXTWG:    'SAP LE/SD: External material group (customs / freight classification)',
  WBSTA:    'SAP LE: Goods movement status at item level',

  // ─────────────────────────────────────────────────────────────
  // SHIPMENT / TRANSPORTATION (VEKP, VEPO, TKH, TKP)
  // ─────────────────────────────────────────────────────────────
  TKNUM:    'SAP LE-TRA: Shipment number (transportation planning document)',
  TPNUM:    'SAP LE-TRA: Transportation planning point number',
  TPRFO:    'SAP LE-TRA: Transportation planning routing',
  TNDR_ACTP:'SAP LE-TRA: Tender accepted price / carrier award price',

  // ─────────────────────────────────────────────────────────────
  // CUSTOMER MASTER (KNA1, KNVV)
  // ─────────────────────────────────────────────────────────────
  NAME1_KNA1:'SAP SD: Customer name (primary name field from KNA1)',
  NAME2_KNA1:'SAP SD: Customer name 2 (continuation from KNA1)',
  ORT01_KNA1:'SAP SD: Customer city (from KNA1)',
  REGIO_KNA1:'SAP SD: Customer region/state (from KNA1)',
  BRSCH:    'SAP SD: Industry code / industry key of customer',
  KVGR1:    'SAP SD: Customer group 1 (additional customer classification)',
  KVGR2:    'SAP SD: Customer group 2 (additional customer classification)',

  // ─────────────────────────────────────────────────────────────
  // BILLING (VBRK, VBRP)
  // ─────────────────────────────────────────────────────────────
  FKART:    'SAP SD: Billing document type',
  FKTYP:    'SAP SD: Billing category (invoice, credit memo, debit memo)',
  FKIMG:    'SAP SD: Billing quantity',
  ERSDA:    'SAP SD: Billing document creation date',

  // ─────────────────────────────────────────────────────────────
  // CLASSIFICATION / BATCH MANAGEMENT (AUSP, CABN, CAWN, KLAH)
  // ─────────────────────────────────────────────────────────────
  OBJEK:    'SAP CA: Object key being classified (e.g. material number or batch)',
  KLART:    'SAP CA: Class type (001 = material class, 023 = batch class)',
  ATNAM:    'SAP CA: Characteristic name (attribute name in classification)',
  ATWRT:    'SAP CA: Characteristic value — alphanumeric value assigned',
  ATWTB:    'SAP CA: Characteristic value description text',
  ATZIS:    'SAP CA: Internal counter for characteristic value row (multiple values)',
  MAFID:    'SAP CA: Object type indicator (K = class object, O = general object)',
  ADZHL:    'SAP CA: Sequence number of characteristic value assignment',
  CHARG:    'SAP MM/CA: Batch number',

  // ─────────────────────────────────────────────────────────────
  // FINANCIAL ACCOUNTING (BKPF, BSEG)
  // ─────────────────────────────────────────────────────────────
  BLART:    'SAP FI: Document type (e.g. SA = G/L, RE = vendor invoice, KZ = vendor payment)',
  BUZEI:    'SAP FI: Line item number within accounting document',
  DMBTR:    'SAP FI: Amount in local (company code) currency',
  HKONT:    'SAP FI: General ledger account number',
  ZUONR:    'SAP FI: Assignment field — reference used for clearing and reporting',
  SGTXT:    'SAP FI: Line item text / posting description',
  GSBER_FI: 'SAP FI: Business area (on FI document line)',

};

/**
 * Look up a human-readable description for a SAP field name.
 * Case-insensitive. Returns null if no glossary entry found,
 * which signals the caller to fall back to generic 'Source field: X'.
 *
 * @param {string} fieldName - SAP technical field name (e.g. 'VBELN')
 * @returns {string|null}
 */
function lookupSapField(fieldName) {
  if (!fieldName) return null;
  return SAP_FIELD_GLOSSARY[fieldName.toUpperCase()] || null;
}

// =============================================================
// GENERIC FIELD GLOSSARY
// Plain-language field names common in non-SAP Alteryx shops
// (ticketing, POS, CRM, order, and shipment feeds). Checked after
// the SAP glossary. Step toward the pluggable glossary packs in
// BACKLOG #1; until then both lists ship together.
// =============================================================
const GENERIC_FIELD_GLOSSARY = {
  // Events / ticketing
  EVENT_ID:           'Event identifier (one row per game or event)',
  EVENT_DATE:         'Calendar date of the event',
  EVENT_NAME:         'Event name as published on the schedule',
  OPPONENT:           'Visiting opponent for the game',
  SEASON:             'Season year',
  GAME_TYPE:          'Game type (regular season, postseason, exhibition)',
  DAY_OF_WEEK:        'Day of week the event was played',
  PROMOTION:          'Promotion or giveaway scheduled for the event',
  TICKET_ID:          'Ticket identifier (one row per seat per event)',
  ACCOUNT_ID:         'Ticketing account identifier (buyer of record)',
  SECTION:            'Seating section',
  PRICE_CODE:         'Ticket price code or price level',
  TICKET_TYPE:        'Ticket type (season, plan, single game, group, comp)',
  SALE_CHANNEL:       'Channel the ticket was sold through (box office, web, mobile, secondary)',
  TICKET_PRICE:       'Face value paid for the ticket, in US dollars',
  SCAN_STATUS:        'Gate scan status for the ticket (Scanned or Not Scanned)',
  IS_SCANNED:         '1 when the ticket was scanned at a gate, else 0',
  TICKETS_SOLD:       'Count of tickets sold (ticketed attendance)',
  SCANNED_ATTENDANCE: 'Count of tickets scanned at the gates (people in the building)',
  // Concessions / retail
  STAND_ID:           'Concession stand or point-of-sale location',
  ITEM_CATEGORY:      'Concession item category (food, beverage, alcohol, merchandise)',
  NET_SALES:          'Concession net sales after discounts, before tax, in US dollars',
  TRANSACTION_COUNT:  'Count of point-of-sale transactions',
  PER_CAP:            'Per capita spend: net sales divided by scanned attendance',
  // Season ticket plans / CRM
  PLAN_TYPE:          'Season ticket plan type (full season, half season, mini plan)',
  ACCOUNT_TYPE:       'Account type (individual or business)',
  TENURE_YEARS:       'Years the account has held season tickets',
  SEATS:              'Number of seats on the plan',
  PLAN_SPEND:         'Total plan spend for the season, in US dollars',
  RENEWAL_STATUS:     'Season ticket renewal status (renewed, cancelled, pending)',
  // Orders / customers / shipments
  ORDER_ID:           'Order identifier',
  ORDER_DATE:         'Date the order was placed',
  CUSTOMER_ID:        'Customer identifier',
  ORDER_TOTAL:        'Order total in US dollars',
  SHIP_DATE:          'Date the order shipped',
  REGION:             'Sales region',
  UNIT_PRICE:         'Net price per unit (net value divided by quantity)',
};

/**
 * Column COMMENT lookup used by the SQL generators: SAP glossary
 * first, then the generic glossary. Returns null when neither has
 * an entry, which signals the caller to fall back to 'Source field: X'.
 */
function lookupFieldComment(fieldName) {
  if (!fieldName) return null;
  return lookupSapField(fieldName) || GENERIC_FIELD_GLOSSARY[fieldName.toUpperCase()] || null;
}
