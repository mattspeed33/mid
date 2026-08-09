// Shared domain types, mirroring the Postgres enums in
// supabase/migrations/0001_init.sql. Keep these in sync with the DB.

export const ENTITIES = ["Auto Nova", "Novus Holdings"] as const;
export type Entity = (typeof ENTITIES)[number];

export const STRATEGIES = ["STR", "MTR", "LTR"] as const;
export type Strategy = (typeof STRATEGIES)[number];

export const PROPERTY_STATUSES = ["Active", "Inactive", "Renovation"] as const;
export type PropertyStatus = (typeof PROPERTY_STATUSES)[number];

export const TXN_TYPES = ["Spend", "Receive"] as const;
export type TxnType = (typeof TXN_TYPES)[number];

// Schedule E expense categories, plus the two non-deductible movements
// (Income, Transfer) and a catch-all. Order is the display order.
export const CATEGORIES = [
  "Advertising",
  "Auto & Travel",
  "Cleaning & Maintenance",
  "Commissions",
  "Insurance",
  "Legal & Professional",
  "Management Fees",
  "Mortgage Interest",
  "Repairs",
  "Supplies",
  "Taxes",
  "Utilities",
  "Software & Subscriptions",
  "Income",
  "Transfer",
  "Other",
] as const;
export type Category = (typeof CATEGORIES)[number];

export interface Property {
  id: string;
  name: string;
  address: string | null;
  entity: Entity;
  strategy: Strategy;
  status: PropertyStatus;
  wifi_network: string | null;
  wifi_password: string | null;
  lockbox_code: string | null;
  air_filter_size: string | null;
  monthly_rent: number | null;
  mortgage_payment: number | null;
  notes: string | null;
  // Hospitable-style stay & turnover fields.
  check_in_time: string | null;
  check_out_time: string | null;
  max_guests: number | null;
  bedrooms: number | null;
  bathrooms: number | null;
  cleaning_fee: number | null;
  cleaner_name: string | null;
  cleaner_phone: string | null;
  parking_notes: string | null;
  trash_day: string | null;
  house_rules: string | null;
  pet_fee: number | null; // per-property default pet fee
  floor_price: number | null; // monthly floor the AI must never negotiate below
  // Listing content shown on the tenant portal (Airbnb-style page).
  headline: string | null; // short tagline
  description: string | null; // marketing description (AI-generated or written)
  amenities: string[]; // curated amenity list
  furnishedfinder_url: string | null; // source FF listing, for best-effort import
  // Approximate (area-level) map coordinates for the guest portal map. Lazily
  // geocoded from the address — never an exact street pin.
  latitude: number | null;
  longitude: number | null;
  created_at: string;
  updated_at: string;
}

// An uploaded property photo (stored in the public property-photos bucket).
export interface PropertyPhoto {
  id: string;
  owner_id: string;
  property_id: string;
  url: string;
  sort_order: number;
  created_at: string;
}

// Fields the user can edit; id/timestamps are managed by the DB.
export type PropertyInput = Omit<
  Property,
  "id" | "created_at" | "updated_at"
>;

export interface Transaction {
  id: string;
  date: string; // ISO date (YYYY-MM-DD)
  payee: string;
  amount: number; // negative = expense, positive = income
  transaction_type: TxnType;
  reference: string | null;
  category: Category;
  property_id: string | null;
  entity: Entity | null;
  balance: number | null;
  source: string | null;
  notes: string | null;
  reservation_id: string | null; // V2: linked payout reconciliation
  created_at: string;
  updated_at: string;
}

// A row as parsed from a Relay CSV, before categorization.
export interface ParsedTxn {
  date: string; // ISO date (YYYY-MM-DD)
  payee: string;
  transaction_type: TxnType;
  reference: string | null;
  amount: number;
  balance: number | null;
}

// A parsed row enriched with Claude's suggestion and user overrides,
// held in the review table before save.
export interface ReviewRow extends ParsedTxn {
  category: Category;
  property_id: string | null;
}

// ---------- V2: reservations & iCal feeds ----------
// Mirrors supabase/migrations/20260611000000_reservations.sql.

export const PLATFORMS = [
  "Airbnb",
  "Furnished Finder",
  "VRBO",
  "Direct",
  "Other",
] as const;
export type Platform = (typeof PLATFORMS)[number];

export interface Reservation {
  id: string;
  property_id: string;
  platform: Platform;
  guest_name: string | null;
  check_in: string; // ISO date
  check_out: string; // ISO date (exclusive — nights = check_out - check_in)
  guest_email: string | null;
  total_rent: number | null;
  // Pricing: snapshots of the property's values at booking time; total_rent is
  // derived from these + the stay length on a 30.5-day month, unless overridden.
  monthly_rent: number | null;
  cleaning_fee: number | null;
  pet_fee: number | null;
  rent_is_custom: boolean;
  lease_url: string | null;
  checkout_url: string | null; // manual Stripe Payment Link for now
  // Learned at checkout (webhook) or on reconcile; null until the guest pays.
  stripe_customer_id: string | null;
  notes: string | null;
  // Carried over from the booking request when one is approved.
  guests: number | null;
  bringing_pet: boolean;
  external_uid: string | null; // iCal UID; null for manual rows
  feed_id: string | null;
  payment_status: PaymentStatus; // Stripe-driven; "failed" raises the dashboard alert
  created_at: string;
  updated_at: string;
}

export type PaymentStatus = "none" | "paid" | "failed";

// The existing reservation that a manual create/edit would overlap, returned to
// the client so it can name the conflict and point at the next free date.
export interface ReservationConflict {
  id: string;
  guest_name: string | null;
  check_in: string;
  check_out: string;
  next_free: string; // earliest date the unit is free on/after the attempted check-in
}

export const BOOKING_REQUEST_STATUSES = [
  "pending",
  "approved",
  "declined",
  "withdrawn",
] as const;
export type BookingRequestStatus = (typeof BOOKING_REQUEST_STATUSES)[number];

// A guest's booking request from the portal. A soft hold: the dates stay
// bookable until the operator approves, at which point a reservation is created
// and linked back here. One row per submission, so a lead that requests again
// after a decline keeps both records.
export interface BookingRequest {
  id: string;
  lead_id: string;
  property_id: string;
  status: BookingRequestStatus;
  check_in: string; // ISO date
  check_out: string; // ISO date, exclusive
  guests: number | null;
  bringing_pet: boolean;
  message: string | null;
  // Contact details as submitted — copied, not joined, so the request still
  // reads correctly after the lead's own details are edited later.
  guest_name: string | null;
  guest_email: string | null;
  guest_phone: string | null;
  quoted_total: number | null; // what the guest was shown at submit time
  decline_reason: string | null;
  reservation_id: string | null;
  decided_at: string | null;
  created_at: string;
  updated_at: string;
}

export type TurnoverStatus = "needed" | "scheduled" | "done" | "skipped";

// One row per departing reservation — the cleaning/turnover event between that
// checkout and the next guest's check-in. Lazily created on first read of
// listTurnovers(), so most reservations never get a row until they're near.
export interface Turnover {
  id: string;
  reservation_id: string;
  property_id: string;
  status: TurnoverStatus;
  scheduled_at: string | null;
  cleaner_name: string | null;
  cleaner_phone: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface IcalFeed {
  id: string;
  owner_id: string;
  property_id: string;
  platform: Platform;
  url: string;
  last_synced_at: string | null;
  created_at: string;
}

// ---------- Home collections (per-property operational records) ----------
// Mirrors supabase/migrations/20260613000000_home_collections.sql.

export const UTILITY_TYPES = [
  "Water",
  "Electric",
  "Gas",
  "Sewer",
  "Trash",
  "Internet",
  "Pest Control",
  "Lawn",
  "HOA",
  "Other",
] as const;
export type UtilityType = (typeof UTILITY_TYPES)[number];

export interface Utility {
  id: string;
  property_id: string;
  type: UtilityType;
  provider: string | null;
  account_number: string | null;
  phone: string | null;
  login_url: string | null;
  autopay: boolean;
  monthly_cost: number | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export const APPLIANCE_CATEGORIES = [
  "Refrigerator",
  "Range/Oven",
  "Dishwasher",
  "Microwave",
  "Washer",
  "Dryer",
  "HVAC",
  "Water heater",
  "Other",
] as const;
export type ApplianceCategory = (typeof APPLIANCE_CATEGORIES)[number];

export interface Appliance {
  id: string;
  property_id: string;
  category: ApplianceCategory;
  name: string | null;
  brand: string | null;
  model: string | null;
  serial: string | null;
  purchase_date: string | null;
  warranty_until: string | null;
  filter_size: string | null;
  manual_url: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export const PAINT_FINISHES = [
  "Flat/Matte",
  "Eggshell",
  "Satin",
  "Semi-gloss",
  "Gloss",
] as const;
export type PaintFinish = (typeof PAINT_FINISHES)[number];

export interface PaintColor {
  id: string;
  property_id: string;
  area: string | null;
  brand: string | null;
  color_name: string | null;
  color_code: string | null;
  finish: PaintFinish | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export const FLOORING_TYPES = [
  "Hardwood",
  "LVP",
  "Laminate",
  "Tile",
  "Carpet",
  "Vinyl",
  "Concrete",
  "Other",
] as const;
export type FlooringType = (typeof FLOORING_TYPES)[number];

export interface Flooring {
  id: string;
  property_id: string;
  area: string | null;
  type: FlooringType | null;
  brand: string | null;
  color_style: string | null;
  vendor: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

// ---------- Settings (singleton) ----------
// Mirrors supabase/migrations/20260616000000_settings.sql.

export interface Settings {
  company_name: string;
  company_subtitle: string;
  rent_days_basis: number;
  default_cleaning_fee: number | null;
  default_pet_fee: number | null;
  default_check_in_time: string | null;
  default_check_out_time: string | null;
  auto_categorize: boolean;
  default_category: Category;
  default_entity: Entity | null;
  fiscal_year_start_month: number;
  from_name: string | null;
  from_email: string | null;
  reply_to: string | null;
  inbound_domain: string | null;
  // AI & pipeline: how autonomously the AI handles the first response, plus the
  // operator's voice so drafts sound like them.
  lead_autonomy: LeadAutonomy;
  ai_voice_sample: string | null;
  ai_signoff: string | null;
  lead_ingest_token: string | null; // FF email-forward capture token
  notify_new_leads: boolean; // email the owner when a new lead is captured
  // Direct outreach to "New Tenant Lead" (housing request) leads sent by email.
  auto_outreach: boolean; // AI auto-sends the first outreach (off = draft for review)
  outreach_tone: string | null; // e.g. "Warm, concise, professional"
  outreach_instructions: string | null; // what a good first outreach looks like
  // Knowledge base — what the conversation AI answers + negotiates from.
  max_discount_pct: number | null; // e.g. 10 = up to 10% off list
  min_stay_nights: number | null;
  max_vacancy_days: number | null; // largest idle gap the AI may leave by a booking
  kb_persona: string | null;
  kb_policies: string | null;
  kb_faqs: KbFaq[] | null;
  direct_phone: string | null;
  direct_email: string | null;
  // Lease questionnaire answers, saved so the operator can tweak and regenerate
  // the AI lease. The generated template itself lives in lease_templates.body.
  lease_intake: LeaseIntake | null;
  // Set when the owner finishes (or explicitly skips) the onboarding wizard.
  // Null distinguishes "brand new, never configured" from "returning owner
  // who just hasn't connected Gmail yet" — both look like DEFAULT_SETTINGS.
  onboarded_at: string | null;
  updated_at: string;
}

export interface KbFaq {
  q: string;
  a: string;
}

// The lease questionnaire an operator fills out so AI can draft a state-aware
// lease template. All fields optional — the AI works with whatever is provided.
export interface LeaseIntake {
  state: string | null; // US state of operation (governing law)
  furnishings: string | null; // what's furnished / included in the unit
  petsAllowed: boolean | null;
  petPolicy: string | null; // deposit/fee/breed rules when pets allowed
  smokingAllowed: boolean | null;
  quietHours: string | null; // e.g. "10pm–8am"
  noiseRules: string | null;
  occupancyLimit: string | null; // max occupants / overnight-guest policy
  subletting: boolean | null; // allowed?
  securityDeposit: string | null; // deposit amount + handling terms
  lateFee: string | null; // late-payment terms
  cancellation: string | null; // cancellation / early-termination policy
  additionalRules: string | null; // any other house rules
  legalStipulations: string | null; // extra clauses / legal notes to include
}

// US states + DC for the questionnaire's "state of operation" dropdown.
export const US_STATES = [
  "Alabama", "Alaska", "Arizona", "Arkansas", "California", "Colorado",
  "Connecticut", "Delaware", "District of Columbia", "Florida", "Georgia",
  "Hawaii", "Idaho", "Illinois", "Indiana", "Iowa", "Kansas", "Kentucky",
  "Louisiana", "Maine", "Maryland", "Massachusetts", "Michigan", "Minnesota",
  "Mississippi", "Missouri", "Montana", "Nebraska", "Nevada", "New Hampshire",
  "New Jersey", "New Mexico", "New York", "North Carolina", "North Dakota",
  "Ohio", "Oklahoma", "Oregon", "Pennsylvania", "Rhode Island",
  "South Carolina", "South Dakota", "Tennessee", "Texas", "Utah", "Vermont",
  "Virginia", "Washington", "West Virginia", "Wisconsin", "Wyoming",
] as const;

// Sensible defaults used before the settings row is read (fail-soft).
export const DEFAULT_SETTINGS: Settings = {
  company_name: "Modernova",
  company_subtitle: "Property management",
  rent_days_basis: 30.5,
  default_cleaning_fee: null,
  default_pet_fee: null,
  default_check_in_time: null,
  default_check_out_time: null,
  auto_categorize: true,
  default_category: "Other",
  default_entity: null,
  fiscal_year_start_month: 1,
  from_name: null,
  from_email: null,
  reply_to: null,
  inbound_domain: null,
  lead_autonomy: "auto",
  ai_voice_sample: null,
  ai_signoff: null,
  lead_ingest_token: null,
  notify_new_leads: true,
  auto_outreach: true,
  outreach_tone: null,
  outreach_instructions: null,
  max_discount_pct: null,
  min_stay_nights: null,
  max_vacancy_days: null,
  kb_persona: null,
  kb_policies: null,
  kb_faqs: null,
  direct_phone: null,
  direct_email: null,
  lease_intake: null,
  onboarded_at: null,
  updated_at: "",
};

export interface EntityPref {
  entity: Entity;
  display_name: string | null;
  color: string | null;
  updated_at: string;
}

// ---------- Email templates / automations ----------
// (The standalone inbox tables message_threads/messages were retired when the lead
//  became the single conversation spine; see conversation.ts + the unify migration.)

export const EMAIL_TEMPLATE_KINDS = [
  "welcome",
  "check_in",
  "check_out",
  "custom",
] as const;
export type EmailTemplateKind = (typeof EMAIL_TEMPLATE_KINDS)[number];

export interface EmailTemplate {
  id: string;
  name: string;
  subject: string;
  body: string;
  kind: EmailTemplateKind;
  enabled: boolean;
  created_at: string;
  updated_at: string;
}

export const AUTOMATION_TRIGGERS = [
  "before_check_in",
  "on_check_in",
  "before_check_out",
  "on_booking_approved",
] as const;
export type AutomationTrigger = (typeof AUTOMATION_TRIGGERS)[number];

// The three date-based triggers run off the daily cron; on_booking_approved
// fires inline from approveBookingRequest. Only the former use offset_days.
export const DATE_AUTOMATION_TRIGGERS = [
  "before_check_in",
  "on_check_in",
  "before_check_out",
] as const;

// Actions a rule can take *before* its template goes out. Only meaningful for
// on_booking_approved — the artifacts they produce are what the template's
// {stripe_checkout_link} / {lease_link} / {intake_link} tokens render from.
export const AUTOMATION_ACTIONS = ["payment_link", "lease", "intake"] as const;
export type AutomationAction = (typeof AUTOMATION_ACTIONS)[number];

export const AUTOMATION_ACTION_LABELS: Record<AutomationAction, string> = {
  payment_link: "Create the Stripe payment link",
  lease: "Generate the lease",
  intake: "Send the guest-details form",
};

export interface Automation {
  id: string;
  owner_id: string;
  name: string;
  enabled: boolean;
  template_id: string | null;
  trigger: AutomationTrigger;
  offset_days: number;
  actions: AutomationAction[];
  filter_platform: Platform | null;
  filter_property_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface EmailSend {
  id: string;
  reservation_id: string | null;
  lead_id: string | null;
  automation_id: string | null;
  template_id: string | null;
  to_email: string;
  subject: string | null;
  body: string | null;
  status: string;
  provider_id: string | null;
  error: string | null;
  created_at: string;
}

// ---------- Leases ----------
// Mirrors supabase/migrations/20260628000000_leases.sql.

export const LEASE_STATUSES = ["draft", "sent", "signed", "void"] as const;
export type LeaseStatus = (typeof LEASE_STATUSES)[number];

export interface LeaseTemplate {
  owner_id: string;
  body: string;
  updated_at: string;
}

export interface Lease {
  id: string;
  owner_id: string;
  reservation_id: string;
  token: string;
  body: string; // merged snapshot — exactly what the guest signs
  status: LeaseStatus;
  signer_name: string | null;
  signed_at: string | null;
  signed_ip: string | null;
  created_at: string;
  updated_at: string;
}

// ---------- Guest intake ----------
// Mirrors supabase/migrations/20260809000000_guest_intake.sql.

export const INTAKE_STATUSES = ["sent", "opened", "submitted"] as const;
export type IntakeStatus = (typeof INTAKE_STATUSES)[number];

export interface GuestIntake {
  id: string;
  owner_id: string;
  reservation_id: string;
  token: string; // public access key for /intake/<token>
  status: IntakeStatus;
  date_of_birth: string | null;
  phone: string | null;
  employer: string | null;
  employer_phone: string | null;
  // Object path in the PRIVATE guest-documents bucket, never a public URL.
  id_doc_path: string | null;
  id_doc_name: string | null;
  id_doc_type: string | null;
  id_doc_size: number | null;
  opened_at: string | null;
  submitted_at: string | null;
  submitted_ip: string | null;
  created_at: string;
  updated_at: string;
}

// The subset the operator can correct by hand from the reservation rail.
export type IntakeEditable = Pick<
  GuestIntake,
  "date_of_birth" | "phone" | "employer" | "employer_phone"
>;

// ---------- Leads / pipeline (the AI GTM CRM spine) ----------
// Mirrors supabase/migrations/20260629000000_leads.sql.

// Pipeline stages in display order. The board renders one column per stage.
export const LEAD_STAGES = [
  "new",
  "contacted",
  "portal_opened",
  "screening",
  "lease_sent",
  "signed",
  "active",
  "renewal",
  "lost",
] as const;
export type LeadStage = (typeof LEAD_STAGES)[number];

// "Won" stages — a booking is in progress or live. These are exempt from the
// trailing-window view filter and the auto-archive sweep: they're live business,
// not stale leads, so they stay on the board regardless of age.
export const WON_STAGES = [
  "lease_sent",
  "signed",
  "active",
  "renewal",
] as const satisfies readonly LeadStage[];

export function isWonStage(stage: LeadStage): boolean {
  return (WON_STAGES as readonly LeadStage[]).includes(stage);
}

export const LEAD_STAGE_LABELS: Record<LeadStage, string> = {
  new: "New Lead",
  contacted: "Contacted",
  portal_opened: "Portal Opened",
  screening: "Screening",
  lease_sent: "Lease Sent",
  signed: "Signed",
  active: "Active Tenant",
  renewal: "Renewal",
  lost: "Lost",
};

export type LeadDraftStatus = "none" | "drafted" | "approved" | "sent";
export type LeadTier = "A" | "B" | "C";
export type LeadAutonomy = "manual" | "review" | "auto";

export interface Lead {
  id: string;
  owner_id: string;
  stage: LeadStage;
  source: Platform;

  guest_name: string | null;
  guest_email: string | null;
  guest_phone: string | null;
  inquiry_message: string | null;
  desired_check_in: string | null; // ISO date
  desired_check_out: string | null; // ISO date
  property_id: string | null;

  profession: string | null;
  employer: string | null;
  profile_summary: string | null;
  enrichment: Record<string, unknown> | null;
  enriched_at: string | null;

  score: number | null; // 0–100
  score_tier: LeadTier | null;
  score_reasons: string[] | null;
  scored_at: string | null;

  draft_subject: string | null;
  draft_body: string | null;
  draft_status: LeadDraftStatus;
  drafted_at: string | null;
  sent_at: string | null;
  ff_reply_posted_at: string | null;

  portal_token: string | null;
  portal_opened_at: string | null;

  reservation_id: string | null;
  external_id: string | null;
  ff_thread_url: string | null; // raw "Reply to This Message" link, for opening the FF thread
  ff_reply_to: string | null; // where replies are sent (FF thread address, or the lead's email)
  ff_message_id: string | null; // FF/Gmail Message-ID to thread replies onto
  ff_subject: string | null; // subject to reply under
  gmail_thread_id: string | null; // owner's Gmail thread id, to keep sends grouped
  reply_token: string | null; // routes inbound replies (replies+/lr+ <token>) back here
  raw_email: string | null;
  needs_review: boolean;

  // Conversation surface (the lead is the single spine for all guest messaging).
  subject: string | null; // conversation title (shown in the inbox lens)
  unread: boolean; // a guest reply landed and the conversation hasn't been opened since
  last_inbound_at: string | null; // when the guest last replied (null = never engaged)

  // Autonomous conversation state.
  needs_attention: boolean;
  attention_reason: string | null;
  last_ai_action: string | null; // sent | shared_portal | proposed_booking | escalated
  asked_discount: number | null;
  auto_engage: boolean; // false = held for review (auto-outreach off) until engaged
  imported_at: string | null; // legacy: set by the removed FF inbox import
  archived: boolean; // set aside, hidden from the pipeline
  archived_at: string | null;

  created_at: string;
  updated_at: string;
  last_activity_at: string;
}

// (The ff_connections table + FfConnection type were retired with the browser
// agent — Furnished Finder is email-only now. The table may remain in the DB but
// nothing reads it.)

// One turn in a lead's conversation (FF email thread or direct email).
export type LeadMessageDirection = "in" | "out";

// A turn is either a real message (sent/received) or an internal note (logged by
// the operator, never delivered). Notes carry direction 'out' by convention.
export const LEAD_MESSAGE_KINDS = ["message", "note"] as const;
export type LeadMessageKind = (typeof LEAD_MESSAGE_KINDS)[number];

// Where an outbound reply goes. Furnished Finder means the platform's relay
// address (in-thread when we have the message id to reply to); email means the
// guest's own inbox. A lead can offer both once a guest shares a real address,
// and which one you pick is a judgment call — so the operator makes it, not us.
export const REPLY_CHANNELS = ["furnished_finder", "email"] as const;
export type ReplyChannel = (typeof REPLY_CHANNELS)[number];

export interface LeadMessage {
  id: string;
  owner_id: string;
  lead_id: string;
  direction: LeadMessageDirection;
  kind: LeadMessageKind;
  channel: string;
  body: string;
  ai_generated: boolean;
  posted_at: string | null; // null only if the outbound email send failed
  gmail_message_id: string | null; // dedup key for messages synced from Gmail
  created_at: string;
}

// Payload to create a lead — from the Furnished Finder email parser / capture.
export interface LeadIngestPayload {
  source?: Platform;
  guestName?: string | null;
  guestEmail?: string | null;
  phone?: string | null;
  message?: string | null;
  desiredCheckIn?: string | null;
  desiredCheckOut?: string | null;
  propertyId?: string | null;
  externalId?: string | null;
  ffThreadUrl?: string | null; // raw FF thread link (external_id holds its normalized form)
  rawEmail?: string | null;
  needsReview?: boolean;
  // Email-only FF threading metadata (so we can reply in-thread via Gmail).
  ffReplyTo?: string | null;
  ffMessageId?: string | null;
  ffSubject?: string | null;
  gmailThreadId?: string | null;
  // Per-lead reply token for direct-email leads (housing requests): their reply
  // to lr+<token>@<inbound_domain> routes back into the lead's conversation.
  replyToken?: string | null;
}
