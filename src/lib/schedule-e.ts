import type { Category } from "./types";

// One-line definitions fed to Claude so it categorizes the way an
// accountant filing Schedule E would. Keep terse; the model reads these.
export const CATEGORY_GUIDANCE: Record<Category, string> = {
  Advertising: "Listing fees, photography, marketing to attract tenants.",
  "Auto & Travel": "Mileage, fuel, travel to/from the property.",
  "Cleaning & Maintenance":
    "Cleaners, turnovers, pest control, landscaping, recurring upkeep.",
  Commissions: "Leasing or booking commissions paid to agents/platforms.",
  Insurance: "Property, liability, and landlord insurance premiums.",
  "Legal & Professional": "Attorneys, accountants, bookkeeping, tax prep.",
  "Management Fees": "Property management company fees.",
  "Mortgage Interest":
    "Mortgage payments and HELOC repayments (interest portion of financing).",
  Repairs: "Fixing something broken: appliances, plumbing, drywall, HVAC.",
  Supplies: "Consumables and small goods: linens, toiletries, hardware.",
  Taxes: "Property taxes and licensing/registration fees.",
  Utilities: "Electric, gas, water, internet, trash, cable.",
  "Software & Subscriptions":
    "SaaS and recurring software: accounting, channel managers, lock apps.",
  Income: "Money received: rent, payouts from Airbnb/Stripe/Furnished Finder.",
  Transfer:
    "Non-expense movement of money between owned accounts. Not deductible.",
  Other: "Anything that does not fit a category above.",
};

// Heuristic examples from the spec, given to Claude to anchor common payees.
export const PAYEE_EXAMPLES: string = [
  "SPECTRUM -> Utilities",
  "M & T MORTGAGE -> Mortgage Interest",
  "AIRBNB PAYMENTS -> Income",
  "STRIPE -> Income (likely a Furnished Finder payout)",
  "INTUIT -> Software & Subscriptions",
  "DUKEENERGY -> Utilities",
  "Walker Pest Management -> Cleaning & Maintenance",
  "HELOC GFCU -> Mortgage Interest (HELOC repayment)",
]
  .map((line) => `- ${line}`)
  .join("\n");
