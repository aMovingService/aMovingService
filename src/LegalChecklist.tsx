import { useState, useEffect, useMemo } from "react";

export type LegalCategory =
  | "all"
  | "corporate"
  | "tax_entity"
  | "carrier_licensing"
  | "customer_contracts"
  | "employment_security";

export interface LegalItem {
  id: string;
  category: "corporate" | "tax_entity" | "carrier_licensing" | "customer_contracts" | "employment_security";
  title: string;
  summary: string;
  priority: "Critical" | "Required" | "Ongoing";
  details: string;
  actionItems: string[];
  reference?: string;
  docLink?: { label: string; url: string };
}

export const LEGAL_ITEMS: LegalItem[] = [
  // 1. Corporate Formation & Governance
  {
    id: "legal-bylaws",
    category: "corporate",
    title: "Draft and Formally Adopt Corporate Bylaws",
    summary: "Establish internal corporate rules for officers, director terms, voting rules, and corporate governance.",
    priority: "Critical",
    details: "Corporate bylaws outline the internal operating framework of A Moving Service Inc. They define quorum requirements, powers of directors, officer roles (President, Secretary, Treasurer), stock issuance procedures, and shareholder voting mechanisms. Must be signed and placed in the corporate records book.",
    actionItems: [
      "Draft standard bylaws for a Delaware corporation (or state of incorporation).",
      "Specify director counts, officer responsibilities, and annual meeting schedules.",
      "Execute and adopt bylaws during the organizational meeting.",
      "Store signed copy in the permanent corporate records binder / vault."
    ],
    reference: "GitHub Issue #5, #15"
  },
  {
    id: "legal-organizational-meeting",
    category: "corporate",
    title: "Hold Organizational Meeting & Record Meeting Minutes",
    summary: "Initial board of directors and shareholder meetings to formalize appointments and corporate resolutions.",
    priority: "Critical",
    details: "The incorporator signs an Incorporator's Statement naming the initial directors. The directors then hold the first meeting to appoint officers, adopt bylaws, authorize stock issuance, select a bank, and set the fiscal year. Minutes must be formally recorded.",
    actionItems: [
      "Incorporator signs statement naming initial board directors.",
      "Hold initial board meeting to appoint officers (CEO/President, Secretary, Treasurer).",
      "Adopt resolutions authorizing bank accounts and stock issuance.",
      "Sign and date minutes; record in the corporate minutes ledger."
    ],
    reference: "GitHub Issue #8, #12, #15",
    docLink: { label: "Sample Corporate Minutes Guide (RocketLawyer)", url: "https://www.rocketlawyer.com/business-and-contracts/business-operations/corporate-records/document/corporate-minutes" }
  },
  {
    id: "legal-stock-issuance",
    category: "corporate",
    title: "Issue Shares of Stock & Maintain Stock Transfer Ledger",
    summary: "Formally issue founder shares, establish par value, and record shareholder ownership in the stock ledger.",
    priority: "Critical",
    details: "Corporations must formally issue shares in exchange for founder capital contributions (cash, intellectual property, or equipment). Prepare paper or digital stock certificates, establish par value (or specify no par value), and maintain a continuous stock transfer ledger.",
    actionItems: [
      "Determine authorized share count and founder allocation from Certificate of Incorporation.",
      "Execute founder stock subscription agreements detailing capital contribution.",
      "Issue numbered stock certificates signed by the President/Secretary.",
      "Record shareholder names, addresses, share counts, and issuance dates in stock transfer ledger."
    ],
    reference: "GitHub Issue #13, #15"
  },
  {
    id: "legal-shareholder-agreement",
    category: "corporate",
    title: "Execute Shareholders' Agreement",
    summary: "Establish transfer restrictions, buy-sell triggers, dispute resolution, and rights of first refusal.",
    priority: "Required",
    details: "Protects closely-held corporations by restricting who can become a shareholder, establishing buy-sell mechanisms in the event of departure, disability, or exit, and defining voting majorities for key corporate decisions.",
    actionItems: [
      "Draft buy-sell provisions and valuation formula for shares.",
      "Define Right of First Refusal (ROFR) upon attempted transfer.",
      "Have all founding shareholders sign and execute the agreement."
    ],
    reference: "GitHub Issue #15"
  },
  {
    id: "legal-delaware-securities-exemption",
    category: "corporate",
    title: "Securities Notice & Exemption Compliance (Form LOE)",
    summary: "Comply with state and federal private placement exemptions for founder stock issuance.",
    priority: "Required",
    details: "Under Delaware and federal law, private offerings to accredited founders are exempt from public registration. If issuing to 35 or fewer unaccredited investors in Delaware, Form LOE (Notice of Limited Offering Exemption) must be filed with the Delaware Department of Justice Investor Protection Unit within 15 days of first sale.",
    actionItems: [
      "Confirm founder accreditation or private offering exemption status.",
      "File Delaware Form LOE if required under state securities rules.",
      "Keep investment representation letters on file with stock records."
    ],
    reference: "GitHub Issue #13"
  },
  {
    id: "legal-registered-agent",
    category: "corporate",
    title: "Maintain Registered Agent & Corporate Address",
    summary: "Maintain a registered agent in Delaware and a verifiable commercial address for legal notices.",
    priority: "Ongoing",
    details: "State law requires maintaining an active registered agent in Delaware and any foreign qualified states to receive service of process, tax notices, and annual filing reminders. Ensure agent fees and renewal dates are tracked.",
    actionItems: [
      "Verify registered agent service status and annual renewal date.",
      "Maintain active commercial physical/virtual mailing address for corporate correspondence.",
      "Update state filings promptly if the registered agent or principal address changes."
    ],
    reference: "GitHub Issue #5, #7"
  },

  // 2. Tax & State Entity Compliance
  {
    id: "legal-ein",
    category: "tax_entity",
    title: "Verify Federal Employer Identification Number (EIN)",
    summary: "Federal tax ID used for banking, payroll, contracts, and state revenue filings.",
    priority: "Critical",
    details: "The IRS EIN (Employer Identification Number) is the fundamental tax identifier for the corporation. Ensure the official IRS CP-575 confirmation letter is stored securely for banking and vendor compliance checks.",
    actionItems: [
      "Obtain or verify IRS EIN letter (Form CP-575).",
      "Store PDF copy in company legal files for banking, Stripe, and licensing applications.",
      "Ensure name on EIN matches Certificate of Incorporation exactly."
    ],
    reference: "GitHub Issue #2, #5, #15",
    docLink: { label: "IRS EIN Verification / Application", url: "https://www.irs.gov/businesses/small-businesses-self-employed/apply-for-an-employer-identification-number-ein-online" }
  },
  {
    id: "legal-s-corp-election",
    category: "tax_entity",
    title: "Evaluate & File IRS Form 2553 (S-Corp Election)",
    summary: "File IRS Form 2553 within 75 days of formation if electing S-Corporation tax treatment.",
    priority: "Required",
    details: "If operating as an S-Corporation to avoid corporate double taxation, IRS Form 2553 ('Election by a Small Business Corporation') must be signed by all shareholders and filed no later than 2 months and 15 days after the beginning of the tax year. Also check state S-Corp election rules (e.g. AR, NJ, NY, OH require separate state elections).",
    actionItems: [
      "Consult with company CPA/tax accountant to confirm S-Corp vs C-Corp suitability.",
      "Complete and have all shareholders sign IRS Form 2553.",
      "Submit via certified mail or fax to the IRS with proof of receipt.",
      "File state-level S-Corp election forms if operating in states requiring separate notification."
    ],
    reference: "GitHub Issue #15",
    docLink: { label: "IRS Form 2553 Instructions", url: "https://www.irs.gov/forms-pubs/about-form-2553" }
  },
  {
    id: "legal-foreign-qualifications",
    category: "tax_entity",
    title: "File Foreign Qualifications in Operating States",
    summary: "Register with the Secretary of State in each state where moving services or offices operate.",
    priority: "Critical",
    details: "Because the corporation is formed in Delaware, doing business in other states (e.g. Washington, California, Oregon, Florida, Georgia) legally requires obtaining a Certificate of Authority / Foreign Qualification before dispatching crews or opening local offices. Failure to qualify can result in fines and inability to enforce contracts in state courts.",
    actionItems: [
      "Order a Certificate of Good Standing from Delaware Division of Corporations.",
      "Appoint a registered agent in each target operational state.",
      "File Application for Certificate of Authority with the Secretary of State (e.g. WA SOS, CA SOS).",
      "Pay state foreign qualification filing fees and secure approved certificate."
    ],
    reference: "GitHub Issue #4, #9, #15"
  },
  {
    id: "legal-dept-of-revenue",
    category: "tax_entity",
    title: "Register with State Departments of Revenue",
    summary: "Establish state tax accounts for business & occupation (B&O), sales tax, and employer withholding.",
    priority: "Required",
    details: "Every state where business is conducted requires registering with the Department of Revenue / Tax Commission. Moving and storage services may be subject to retail sales tax, gross receipts taxes (e.g. WA B&O tax), or specialized transportation excise taxes.",
    actionItems: [
      "Register online with the state DOR (e.g. WA Dept of Revenue, CA CDTFA, OR Dept of Revenue).",
      "Determine state sales tax liability on moving labor vs. packing materials / boxes.",
      "Set up state tax filing calendar (monthly, quarterly, or annual reporting schedule)."
    ],
    reference: "GitHub Issue #9, #10"
  },
  {
    id: "legal-delaware-franchise-tax",
    category: "tax_entity",
    title: "Delaware Annual Report & Franchise Tax Tracking",
    summary: "Annual filing due March 1 every year to keep corporation in good standing.",
    priority: "Ongoing",
    details: "Delaware corporations must file an Annual Report and pay Delaware Franchise Tax by March 1 every year. Calculate tax using both the Authorized Shares Method and the Assumed Par Value Capital Method to legally minimize the franchise tax payment.",
    actionItems: [
      "Calendar March 1 annual deadline for Delaware Division of Corporations filing.",
      "Calculate franchise tax using Assumed Par Value method to avoid paying high authorized-share minimums.",
      "File online at corp.delaware.gov and save the confirmation filing receipt."
    ],
    reference: "GitHub Issue #10, #15",
    docLink: { label: "Delaware Franchise Tax Portal", url: "https://corp.delaware.gov/paytaxes/" }
  },
  {
    id: "legal-duns-number",
    category: "tax_entity",
    title: "Obtain Dun & Bradstreet D-U-N-S Number",
    summary: "Unique 9-digit business identifier used for commercial credit, government contracts, and enterprise vendors.",
    priority: "Required",
    details: "A D-U-N-S number establishes the company's business credit file with Dun & Bradstreet. Required by Apple Developer, government agencies, corporate shippers, and merchant financing providers.",
    actionItems: [
      "Submit free D-U-N-S registration request on D&B website using exact corporate legal name.",
      "Provide proof of business address and EIN.",
      "Record D-U-N-S number in company master records."
    ],
    reference: "GitHub Issue #6",
    docLink: { label: "Dun & Bradstreet Registration", url: "https://www.dnb.com/duns-number/get-a-duns.html" }
  },

  // 3. Moving Industry Licensing & Transportation Authorities
  {
    id: "legal-dot-fmcsa",
    category: "carrier_licensing",
    title: "Obtain USDOT Number & FMCSA Operating Authority",
    summary: "Federal motor carrier authority (USDOT & MC/FF number) for interstate moves and moving brokerage.",
    priority: "Critical",
    details: "Transporting household goods across state lines or arranging/brokering interstate moves requires operating authority from the Federal Motor Carrier Safety Administration (FMCSA). Household goods (HHG) carriers/brokers must hold active USDOT and MC/FF numbers and comply with federal consumer protection rules (49 CFR Part 375).",
    actionItems: [
      "Register via FMCSA Unified Registration System (URS) for USDOT and MC/FF number.",
      "Designate process agents via Form BOC-3 in all 50 states.",
      "Maintain active safety rating and complete FMCSA New Entrant Safety Audit requirements.",
      "Display USDOT and MC numbers on website, estimates, and moving vehicles."
    ],
    reference: "GitHub Issue #15",
    docLink: { label: "FMCSA Household Goods Registration", url: "https://www.fmcsa.dot.gov/registration" }
  },
  {
    id: "legal-state-hhg-permit",
    category: "carrier_licensing",
    title: "Obtain State Household Goods (HHG) Carriers Permit",
    summary: "State utility / transportation commission moving permits (e.g. WA UTC, CA BHGS) for intrastate moves.",
    priority: "Critical",
    details: "Nearly all states regulate in-state (intrastate) household goods movers through utility commissions (e.g. Washington UTC Household Goods Permit, California Bureau of Household Goods and Services BHGS permit). Operating intrastate moves without a state permit is illegal and subject to severe misdemeanor penalties and vehicle impoundment.",
    actionItems: [
      "Submit Household Goods Carrier Application to state commission (e.g. WA UTC or CA BHGS).",
      "Pass criminal background checks and vehicle safety inspections where required.",
      "Submit evidence of financial fitness and adequate working capital.",
      "Display state carrier permit number on all advertising, websites, and vehicles."
    ],
    reference: "GitHub Issue #15",
    docLink: { label: "WA UTC Household Goods Carrier Info", url: "https://www.utc.wa.gov/regulated-industries/transportation/regulated-transportation-industries/household-goods-carriers" }
  },
  {
    id: "legal-surety-bond",
    category: "carrier_licensing",
    title: "Secure Moving Company Surety Bond",
    summary: "Transportation surety bond (e.g. $75,000 BMC-84 broker bond or state HHG compliance bond).",
    priority: "Critical",
    details: "Surety bonds guarantee that the moving company complies with applicable consumer protection statutes and carrier obligations. Federal property/household goods brokers require a $75,000 BMC-84 bond; state permits often require individual $5,000–$25,000 compliance bonds.",
    actionItems: [
      "Obtain surety bond quotes from a licensed commercial surety provider.",
      "Execute bond and file electronic proof directly with FMCSA (Form BMC-84/BMC-85) or state commission.",
      "Calendar annual bond premium renewal."
    ],
    reference: "GitHub Issue #11, #15"
  },
  {
    id: "legal-commercial-cargo-insurance",
    category: "carrier_licensing",
    title: "Obtain Commercial General Liability & Cargo Insurance",
    summary: "Comprehensive liability ($1M–$2M) and cargo liability to protect customer property in transit.",
    priority: "Critical",
    details: "Standard general liability insurance protects against on-site property damage (e.g. wall scuffs, hardwood floor damage, entryway damage). Commercial Cargo Insurance specifically covers goods while being loaded, transported, and unloaded. Certificate of Insurance (COI) must be on file with regulatory bodies.",
    actionItems: [
      "Secure minimum $1,000,000 / $2,000,000 Commercial General Liability policy.",
      "Bind Commercial Inland Marine / Motor Truck Cargo insurance (minimum $50,000–$100,000 per truckload).",
      "Ensure insurance broker submits Form BMC-91 or BMC-91X filing to FMCSA.",
      "Establish automated Certificate of Insurance (COI) issuing for commercial buildings requiring proof."
    ],
    reference: "GitHub Issue #11, #15"
  },
  {
    id: "legal-commercial-auto",
    category: "carrier_licensing",
    title: "Commercial Auto Fleet Insurance & Vehicle Registrations",
    summary: "Commercial auto liability ($750K–$1M+ under DOT rules) and commercial vehicle registration.",
    priority: "Required",
    details: "Under DOT regulations, commercial motor vehicles transporting property over 10,001 lbs require mandatory public liability coverage ($750,000 to $1,000,000+ depending on GVWR). Personal auto policies will deny claims occurring during commercial moving operations.",
    actionItems: [
      "Bind commercial auto insurance policy covering all company moving trucks and cargo vans.",
      "Verify 'Hired & Non-Owned Auto' endorsement is included if using rental trucks or crew personal vehicles.",
      "Conduct annual driver record (MVR) checks for all moving crew drivers."
    ],
    reference: "GitHub Issue #11"
  },
  {
    id: "legal-tariff-filing",
    category: "carrier_licensing",
    title: "Publish and File Moving Tariff Schedule",
    summary: "Written schedule of maximum rates, hourly charges, travel time, and accessorial fees.",
    priority: "Required",
    details: "State and federal moving regulations require carriers to publish a clear Tariff — an official schedule of rates, hourly charges, fuel surcharges, packing material costs, and accessorial fees. Mover cannot charge rates higher than its published tariff without written amendment.",
    actionItems: [
      "Draft official Maximum Rate Tariff outlining hourly labor rates ($125/hr), travel time, stair fees, and piano/heavy item surcharges.",
      "File tariff with state regulatory commission where mandated (e.g. WA UTC Tariff No. 15-C or CA Maximum Rate Tariff 4).",
      "Keep a printed and digital copy of the tariff available for customer inspection."
    ],
    reference: "GitHub Issue #15"
  },

  // 4. Customer Move Contracts & Consumer Documents (Day of Move)
  {
    id: "legal-bill-of-lading",
    category: "customer_contracts",
    title: "Create Standard Bill of Lading (Shipping Contract)",
    summary: "Mandatory shipping document acting as the receipt, title, and legally binding contract for every move.",
    priority: "Critical",
    details: "The Bill of Lading is required by federal and state law for every household goods shipment. It must state carrier name, USDOT/state permit number, origin/destination addresses, agreed arrival window, rates, declared valuation option, payment terms, and signed customer acknowledgment at pickup and delivery.",
    actionItems: [
      "Draft standard Bill of Lading template conforming to 49 CFR § 375.505.",
      "Include signature lines for starting release and final delivery condition release.",
      "Provide customer with a signed physical or digital copy before the truck departs origin.",
      "Retain completed Bills of Lading in customer files for a minimum of 3 years."
    ],
    reference: "GitHub Issue #55"
  },
  {
    id: "legal-written-estimate",
    category: "customer_contracts",
    title: "Written Estimate & Order for Service Agreement",
    summary: "Clear written binding or non-binding estimate provided before work commences.",
    priority: "Critical",
    details: "Law prohibits verbal-only estimates. All estimates must be in writing and clearly designated as 'Binding Estimate' or 'Non-Binding Estimate'. It must detail labor hours, crew size, deposit credits, and any conditions that could result in revised charges.",
    actionItems: [
      "Implement standardized Written Estimate & Order for Service agreement form.",
      "Include explicit 48-hour cancellation and deposit refund terms ($250 deposit applied to bill).",
      "Ensure customer signs confirmation prior to labor dispatch."
    ],
    reference: "GitHub Issue #55"
  },
  {
    id: "legal-valuation-declaration",
    category: "customer_contracts",
    title: "Valuation & Loss/Damage Declaration Form",
    summary: "Customer selection between Released Value Protection (60¢/lb) and Full Value Protection.",
    priority: "Critical",
    details: "Moving carriers must provide customers a written choice between: (1) Released Value Protection (default minimal coverage of 60 cents per pound per article at no additional charge), and (2) Full Value Protection (replacement value with deductible options). Customer must initial their chosen option.",
    actionItems: [
      "Draft standard Valuation Addendum with bold warning disclosures.",
      "Provide required check-boxes and initial lines for customer selection.",
      "Include 'Items of Extraordinary Value' declaration clause (items over $100 per pound like jewelry, art, electronics)."
    ],
    reference: "GitHub Issue #55"
  },
  {
    id: "legal-inventory-sheet",
    category: "customer_contracts",
    title: "Household Goods Descriptive Inventory Sheet",
    summary: "Item-by-item condition log documenting pre-existing scratches, tears, or structural wear.",
    priority: "Required",
    details: "Protects both mover and customer by recording the exact condition of furniture and boxed goods before loading. Uses standard condition codes (e.g. SC = scratched, CH = chipped, TE = torn, D = dented). Signed by both parties at origin and destination.",
    actionItems: [
      "Design standard inventory sheet with standard moving industry condition code legend.",
      "Crew leader completes walk-through and notes pre-existing damage with customer before loading.",
      "Customer signs at origin verifying condition and at destination confirming delivery of all pieces."
    ],
    reference: "GitHub Issue #55"
  },
  {
    id: "legal-consumer-rights-booklet",
    category: "customer_contracts",
    title: "Provide Consumer Rights Information Booklet",
    summary: "Federal / state mandated distribution of 'Your Rights and Responsibilities When You Move'.",
    priority: "Required",
    details: "Federal regulations (FMCSA) and state laws strictly require providing prospective moving customers with the official consumer pamphlet ('Your Rights and Responsibilities When You Move' and 'Ready to Move?') prior to executing a contract or taking a deposit.",
    actionItems: [
      "Publish downloadable PDF links to 'Your Rights and Responsibilities When You Move' on website.",
      "Include mandatory consumer rights disclosure on all quotes and booking confirmation emails.",
      "Maintain timestamped record of consumer rights acknowledgment in customer profile."
    ],
    reference: "GitHub Issue #15, #55",
    docLink: { label: "FMCSA Consumer Rights Pamphlet", url: "https://www.fmcsa.dot.gov/protect-your-move/consumer-rights" }
  },
  {
    id: "legal-claims-arbitration",
    category: "customer_contracts",
    title: "Claims Procedure & Neutral Dispute Arbitration Program",
    summary: "Written process for customer loss/damage claims and neutral arbitration for unresolved disputes.",
    priority: "Required",
    details: "Household goods carriers are legally required to establish a fair, transparent claims process (minimum 9 months for customer to file claim under federal rules) and offer an approved neutral arbitration program for resolving loss/damage disputes.",
    actionItems: [
      "Draft written Claims Procedure document stating deadlines (9 months federal, state specifics) and investigation timelines (30 days acknowledgement, 120 days resolution).",
      "Enroll in an approved neutral arbitration program (e.g. American Moving & Storage Association / ATA dispute program).",
      "Make claims form accessible online or via customer support."
    ],
    reference: "GitHub Issue #55"
  },

  // 5. Employment, Labor & Information Security
  {
    id: "legal-infosec-policy",
    category: "employment_security",
    title: "Information Security & Customer Data Privacy Policy",
    summary: "Establish company cybersecurity, customer PII protection, and PCI-DSS compliance policy.",
    priority: "Critical",
    details: "A Moving Service collects sensitive customer personal data, addresses, move schedules, and uses Stripe for payments. An internal Information Security Policy defines access control, password requirements, secure handling of customer records, and incident response procedures.",
    actionItems: [
      "Adopt formal Information Security Policy covering customer PII and staff authentication.",
      "Ensure PCI-DSS SAQ-A compliance (all credit card inputs handled exclusively by Stripe checkout).",
      "Restrict staff Firebase access strictly to verified company accounts with least-privilege claims.",
      "Document annual review and data backup procedures."
    ],
    reference: "GitHub Issue #18"
  },
  {
    id: "legal-employee-agreements",
    category: "employment_security",
    title: "Employment & Independent Contractor Agreements",
    summary: "Written contracts defining job roles, confidentiality, customer non-solicitation, and IP protection.",
    priority: "Required",
    details: "Every crew member, driver, and contractor should execute a written agreement prior to dispatch. Ensures clear classification, outlines equipment care standards, customer confidentiality, and non-solicitation of moving clients.",
    actionItems: [
      "Draft standard Employment Agreement for movers and drivers.",
      "Draft Independent Contractor Agreement (ICA) for third-party logistics or specialized packing consultants.",
      "Include Confidentiality, Non-Disclosure, and Code of Conduct provisions."
    ],
    reference: "GitHub Issue #15"
  },
  {
    id: "legal-payroll-onboarding-tax",
    category: "employment_security",
    title: "Employee Tax & Eligibility Onboarding (W-4 & I-9)",
    summary: "IRS Form W-4 and mandatory USCIS Form I-9 verification for all hired moving personnel.",
    priority: "Critical",
    details: "Federal law requires completing Form I-9 within 3 business days of hire to verify identity and employment authorization. IRS Form W-4 is required for accurate federal and state wage withholding.",
    actionItems: [
      "Collect signed IRS Form W-4 from all new hires.",
      "Complete USCIS Form I-9 and inspect valid identification documents (List A or B+C).",
      "Retain I-9 forms securely for 3 years after hire date or 1 year after termination.",
      "Set up automated payroll withholding system (Gusto, ADP, QuickBooks, or similar)."
    ],
    reference: "GitHub Issue #15, #19",
    docLink: { label: "USCIS Form I-9 Download", url: "https://www.uscis.gov/i-9" }
  },
  {
    id: "legal-workers-comp",
    category: "employment_security",
    title: "Workers' Compensation & State Unemployment Registration",
    summary: "Mandatory workers' compensation insurance and state unemployment tax (SUTA) registrations.",
    priority: "Critical",
    details: "Moving involves heavy lifting, stairs, and physical risk. Workers' Compensation insurance is strictly mandatory in virtually every state for moving laborers. Operating without workers' comp triggers severe state stop-work orders and personal civil/criminal liability.",
    actionItems: [
      "Bind statutory Workers' Compensation insurance covering all moving crew classifications (Code 8292 / 7229 depending on state).",
      "Register with State Employment Security Department for State Unemployment Tax (SUTA).",
      "Provide new hires with required state workers' compensation informational notices."
    ],
    reference: "GitHub Issue #11, #15"
  },
  {
    id: "legal-workplace-safety",
    category: "employment_security",
    title: "Employee Handbook & Moving Safety Program (OSHA)",
    summary: "Written employee handbook, injury prevention plan, lifting safety, and hazardous material rules.",
    priority: "Required",
    details: "An employee handbook sets workplace expectations, anti-harassment policies, attendance, drug-free workplace rules, and safety protocols. Moving companies must establish an Injury and Illness Prevention Program (IIPP) covering back safety, dolly/strap usage, and prohibited hazardous materials (propane tanks, chemicals, ammunition).",
    actionItems: [
      "Draft comprehensive Employee Handbook covering company policies and code of conduct.",
      "Establish written Moving Safety & Hazard Communication plan.",
      "Obtain signed employee handbook acknowledgment forms from all staff."
    ],
    reference: "GitHub Issue #15"
  },
  {
    id: "legal-business-banking-separation",
    category: "employment_security",
    title: "Dedicated Commercial Banking & Merchant Separation",
    summary: "Maintain strict corporate veil separation with business accounts; no commingling of personal funds.",
    priority: "Critical",
    details: "To preserve corporate limited liability protection (preventing 'piercing the corporate veil'), all company revenues, Stripe deposit payouts, and moving expenses must flow strictly through a dedicated corporate bank account and business credit card in the corporation's name.",
    actionItems: [
      "Ensure corporate checking and operating accounts are in the exact legal company name using company EIN.",
      "Verify Stripe payout destination matches corporate business checking account.",
      "Strictly prohibit any commingling of personal and business transactions."
    ],
    reference: "GitHub Issue #1, #15"
  }
];

const STORAGE_KEY = "ams_legal_checklist_completed_v1";

export function LegalChecklist() {
  const [completedIds, setCompletedIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [category, setCategory] = useState<LegalCategory>("all");
  const [priorityFilter, setPriorityFilter] = useState<"all" | "Critical" | "Required" | "Ongoing">("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "pending" | "completed">("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(completedIds));
    } catch {
      // storage unavailable
    }
  }, [completedIds]);

  const toggleItem = (id: string) => {
    setCompletedIds((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id]
    );
  };

  const markAll = () => {
    setCompletedIds(LEGAL_ITEMS.map((item) => item.id));
  };

  const resetAll = () => {
    if (window.confirm("Reset all checked items in the legal checklist?")) {
      setCompletedIds([]);
    }
  };

  const filteredItems = useMemo(() => {
    return LEGAL_ITEMS.filter((item) => {
      if (category !== "all" && item.category !== category) return false;
      if (priorityFilter !== "all" && item.priority !== priorityFilter) return false;
      const isDone = completedIds.includes(item.id);
      if (statusFilter === "pending" && isDone) return false;
      if (statusFilter === "completed" && !isDone) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matches =
          item.title.toLowerCase().includes(q) ||
          item.summary.toLowerCase().includes(q) ||
          item.details.toLowerCase().includes(q) ||
          (item.reference && item.reference.toLowerCase().includes(q));
        if (!matches) return false;
      }
      return true;
    });
  }, [category, priorityFilter, statusFilter, searchQuery, completedIds]);

  const totalCount = LEGAL_ITEMS.length;
  const completedCount = completedIds.length;
  const percentComplete = Math.round((completedCount / totalCount) * 100);

  const categoryCounts = useMemo(() => {
    const counts: Record<string, { total: number; done: number }> = {
      corporate: { total: 0, done: 0 },
      tax_entity: { total: 0, done: 0 },
      carrier_licensing: { total: 0, done: 0 },
      customer_contracts: { total: 0, done: 0 },
      employment_security: { total: 0, done: 0 }
    };
    for (const item of LEGAL_ITEMS) {
      counts[item.category].total += 1;
      if (completedIds.includes(item.id)) counts[item.category].done += 1;
    }
    return counts;
  }, [completedIds]);

  return (
    <section className="legal-checklist-wrapper" aria-label="Legal and Compliance Checklist">
      <div className="checklist-header">
        <div>
          <span className="checklist-badge">Legal &amp; Regulatory Compliance</span>
          <h2>Operating Checklist</h2>
          <p className="checklist-intro">
            Mandatory corporate governance, moving industry authorities, state permits, customer moving documentation, and labor compliance required for A Moving Service.
          </p>
        </div>
        <div className="checklist-progress-card">
          <div className="checklist-progress-top">
            <strong>{percentComplete}% Completed</strong>
            <span>{completedCount} of {totalCount} items</span>
          </div>
          <div className="checklist-progress-track">
            <div
              className="checklist-progress-fill"
              style={{ width: `${percentComplete}%` }}
              role="progressbar"
              aria-valuenow={percentComplete}
              aria-valuemin={0}
              aria-valuemax={100}
            />
          </div>
          <div className="checklist-progress-actions">
            <button type="button" className="checklist-btn-text" onClick={markAll}>
              Mark all complete
            </button>
            <button type="button" className="checklist-btn-text checklist-btn-danger" onClick={resetAll}>
              Reset checklist
            </button>
          </div>
        </div>
      </div>

      <div className="checklist-controls">
        <div className="checklist-categories" role="tablist" aria-label="Filter by legal category">
          <button
            type="button"
            role="tab"
            aria-selected={category === "all"}
            className={`checklist-tab ${category === "all" ? "is-active" : ""}`}
            onClick={() => setCategory("all")}
          >
            All Categories ({totalCount})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={category === "corporate"}
            className={`checklist-tab ${category === "corporate" ? "is-active" : ""}`}
            onClick={() => setCategory("corporate")}
          >
            Corporate Governance ({categoryCounts.corporate.done}/{categoryCounts.corporate.total})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={category === "tax_entity"}
            className={`checklist-tab ${category === "tax_entity" ? "is-active" : ""}`}
            onClick={() => setCategory("tax_entity")}
          >
            Tax &amp; State Filings ({categoryCounts.tax_entity.done}/{categoryCounts.tax_entity.total})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={category === "carrier_licensing"}
            className={`checklist-tab ${category === "carrier_licensing" ? "is-active" : ""}`}
            onClick={() => setCategory("carrier_licensing")}
          >
            Moving Permits &amp; Bonds ({categoryCounts.carrier_licensing.done}/{categoryCounts.carrier_licensing.total})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={category === "customer_contracts"}
            className={`checklist-tab ${category === "customer_contracts" ? "is-active" : ""}`}
            onClick={() => setCategory("customer_contracts")}
          >
            Customer Move Contracts ({categoryCounts.customer_contracts.done}/{categoryCounts.customer_contracts.total})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={category === "employment_security"}
            className={`checklist-tab ${category === "employment_security" ? "is-active" : ""}`}
            onClick={() => setCategory("employment_security")}
          >
            Labor, Policies &amp; Security ({categoryCounts.employment_security.done}/{categoryCounts.employment_security.total})
          </button>
        </div>

        <div className="checklist-filters-bar">
          <input
            type="search"
            className="checklist-search"
            placeholder="Search legal items, permits, IRS forms, or contracts…"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label="Search checklist"
          />

          <div className="checklist-filter-group">
            <label htmlFor="legal-status-select" className="checklist-filter-label">Status:</label>
            <select
              id="legal-status-select"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as any)}
              className="checklist-select"
            >
              <option value="all">All statuses</option>
              <option value="pending">Pending only</option>
              <option value="completed">Completed only</option>
            </select>
          </div>

          <div className="checklist-filter-group">
            <label htmlFor="legal-priority-select" className="checklist-filter-label">Priority:</label>
            <select
              id="legal-priority-select"
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value as any)}
              className="checklist-select"
            >
              <option value="all">All priorities</option>
              <option value="Critical">Critical</option>
              <option value="Required">Required</option>
              <option value="Ongoing">Ongoing</option>
            </select>
          </div>
        </div>
      </div>

      <div className="checklist-items-list" role="list">
        {filteredItems.length === 0 ? (
          <div className="checklist-empty">
            <p>No legal items match your current filter or search criteria.</p>
          </div>
        ) : (
          filteredItems.map((item) => {
            const isCompleted = completedIds.includes(item.id);
            const isExpanded = expandedId === item.id;

            return (
              <div
                key={item.id}
                role="listitem"
                className={`checklist-card ${isCompleted ? "is-completed" : ""} ${isExpanded ? "is-expanded" : ""}`}
              >
                <div className="checklist-card-main">
                  <label className="checklist-checkbox-wrapper">
                    <input
                      type="checkbox"
                      checked={isCompleted}
                      onChange={() => toggleItem(item.id)}
                      className="checklist-checkbox"
                    />
                    <span className="checklist-custom-checkbox" aria-hidden="true" />
                  </label>

                  <div className="checklist-card-content">
                    <div className="checklist-card-title-row">
                      <h3
                        className="checklist-item-title"
                        onClick={() => setExpandedId(isExpanded ? null : item.id)}
                      >
                        {item.title}
                      </h3>
                      <div className="checklist-tags">
                        <span className={`checklist-tag priority-${item.priority.toLowerCase()}`}>
                          {item.priority}
                        </span>
                        {item.reference && (
                          <span className="checklist-tag tag-ref">
                            {item.reference}
                          </span>
                        )}
                      </div>
                    </div>
                    <p className="checklist-summary">{item.summary}</p>
                  </div>

                  <button
                    type="button"
                    className="checklist-expand-btn"
                    onClick={() => setExpandedId(isExpanded ? null : item.id)}
                    aria-expanded={isExpanded}
                    aria-label={isExpanded ? "Collapse item details" : "Expand item details"}
                  >
                    <svg
                      viewBox="0 0 24 24"
                      className={`checklist-expand-icon ${isExpanded ? "is-open" : ""}`}
                      aria-hidden="true"
                    >
                      <path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                    </svg>
                  </button>
                </div>

                {isExpanded && (
                  <div className="checklist-card-details">
                    <div className="checklist-detail-block">
                      <strong>Legal &amp; Operational Context:</strong>
                      <p>{item.details}</p>
                    </div>

                    <div className="checklist-action-steps">
                      <strong>Action Steps:</strong>
                      <ul>
                        {item.actionItems.map((action, i) => (
                          <li key={i}>{action}</li>
                        ))}
                      </ul>
                    </div>

                    <div className="checklist-card-footer">
                      {item.docLink && (
                        <a
                          href={item.docLink.url}
                          target="_blank"
                          rel="noreferrer noopener"
                          className="checklist-doc-link"
                        >
                          {item.docLink.label} &rarr;
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => toggleItem(item.id)}
                        className={`checklist-status-toggle ${isCompleted ? "btn-undo" : "btn-done"}`}
                      >
                        {isCompleted ? "Mark as Pending" : "Mark as Done"}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}

