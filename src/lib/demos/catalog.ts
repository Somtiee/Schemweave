/**
 * The five demo applications, described as data. Every name, company and person is fictional. The same generic
 * factory (src/core/demo/factory.ts) builds each one from its documents; the only per-demo input is this description.
 *
 * `scripts/build-demo-fixtures.ts` writes the source files to public/demo/<id>/ from this catalog, so the downloadable
 * documents and the documents the tests import are the same bytes.
 */

export type DocBlock =
  | { type: "heading"; text: string; level?: 1 | 2 }
  | { type: "p"; text: string }
  | { type: "item"; text: string }
  | { type: "table"; rows: string[][] };

export type DemoFile =
  | { kind: "csv"; fileName: string; rows: string[][] }
  | { kind: "xlsx"; fileName: string; sheet: string; rows: Array<Array<string | number>> }
  | { kind: "docx"; fileName: string; blocks: DocBlock[] }
  | { kind: "pdf"; fileName: string; lines: string[] };

export interface ManualRuleDescription {
  statementContains: string;
  expression: string;
  mode: "constraint" | "trigger";
  action: "require-approval" | "require-document" | "reject" | "validate" | "set-status" | "perform" | "complete-first";
  requiredRole?: string;
}

export interface DemoDescription {
  id: "inventory" | "leave" | "transcripts" | "procurement" | "assets";
  title: string;
  /** One sentence for the gallery. */
  summary: string;
  /** Who uses it and for what, for the guide. */
  scenario: string;
  files: DemoFile[];
  /** Documents that arrive after the first build, as a later revision of a document already in the project. */
  laterRevisions: string[];
  preload: {
    workflowEntity: string;
    acceptDocumentTables: boolean;
    approveRules: "none" | "all";
    acknowledgeCritical: boolean;
    manualRules: ManualRuleDescription[];
  };
}

const POLICY_HEADER = "Synthetic example for demonstration. It describes no real organisation.";

const procurementPolicy = (version: 1 | 2): string[] => [
  `# Procurement Policy v${version} (synthetic)`,
  POLICY_HEADER,
  "## Approval authority",
  "All purchase requests require supervisor approval.",
  "Purchase requests of at least 50,000 require finance approval.",
  version === 1 ? "Purchase requests above 500,000 require director approval." : "Purchase requests above 1,000,000 require director approval.",
  "## Budget control",
  "The amount must be greater than 0.",
  "The amount of a request must not exceed the remaining budget of its cost center.",
  "Requests over the remaining budget are rejected and the requester is told why.",
];

export const DEMOS: DemoDescription[] = [
  {
    id: "inventory",
    title: "Inventory management",
    summary: "Products, suppliers, stock levels, reorder thresholds and purchase approvals for a fictional retail chain.",
    scenario: "A store warehouse team keeps stock counts, reorders below the reorder level and asks for approval of large purchases.",
    files: [
      {
        kind: "xlsx",
        fileName: "Inventory.xlsx",
        sheet: "Products",
        rows: [
          ["Product Code", "Product Name", "Supplier ID", "Quantity", "Reorder Level", "Unit Cost"],
          ["PRD-1001", "Cotton towel", "SUP-01", 240, 80, 6.5],
          ["PRD-1002", "Ceramic mug", "SUP-02", 36, 40, 3.2],
          ["PRD-1003", "Wooden shelf", "SUP-03", 12, 10, 48],
          ["PRD-1004", "Desk lamp", "SUP-02", 75, 20, 17.9],
          ["PRD-1005", "Garden hose", "SUP-04", 9, 15, 22.4],
          ["PRD-1006", "Pine chair", "SUP-05", 14, 10, 65],
        ],
      },
      {
        kind: "csv",
        fileName: "Suppliers.csv",
        rows: [
          ["Supplier ID", "Supplier Name", "Lead Time Days", "Country"],
          ["SUP-01", "Harbour Textiles Ltd", "14", "Portugal"],
          ["SUP-02", "Ember Ceramics", "21", "Italy"],
          ["SUP-03", "Oakline Timber", "10", "Poland"],
          ["SUP-04", "Garden Works", "7", "Netherlands"],
          ["SUP-05", "Quayside Packaging", "12", "Belgium"],
        ],
      },
      {
        kind: "pdf",
        fileName: "StockManagementPolicy.pdf",
        lines: [
          "# Stock Management Policy (synthetic)",
          POLICY_HEADER,
          "All purchase requests require warehouse manager approval.",
          "Purchase requests above 50,000 require finance director approval.",
          "The quantity must be greater than 0.",
          "Products must be reordered when the quantity is below the reorder level.",
          "Each purchase request must include a supplier quote.",
        ],
      },
      {
        kind: "docx",
        fileName: "PurchaseRequestForm.docx",
        blocks: [
          { type: "heading", text: "Purchase request form (synthetic)" },
          { type: "p", text: "Use this form to ask for stock to be bought from a supplier." },
          { type: "heading", text: "Purchase requests", level: 2 },
          {
            type: "table",
            rows: [
              ["Request Number", "Product Code", "Units Requested", "Amount", "Requested By"],
              ["PR-0001", "PRD-1002", "120", "384", "Store team A"],
              ["PR-0002", "PRD-1005", "40", "896", "Store team B"],
            ],
          },
          { type: "heading", text: "Procedure", level: 2 },
          { type: "item", text: "Check the stock level in the inventory." },
          { type: "item", text: "Attach the supplier quote." },
          { type: "item", text: "Send the request for approval." },
        ],
      },
    ],
    laterRevisions: [],
    preload: {
      workflowEntity: "PurchaseRequest",
      acceptDocumentTables: true,
      approveRules: "all",
      acknowledgeCritical: true,
      manualRules: [],
    },
  },
  {
    id: "leave",
    title: "Employee leave management",
    summary: "Employee records, leave balances, leave applications with supervisor and HR approval, and department analytics.",
    scenario: "An HR team checks leave requests against each employee's balance, routes them to the supervisor and HR, and reports absence by department.",
    files: [
      {
        kind: "xlsx",
        fileName: "Employees.xlsx",
        sheet: "Employees",
        rows: [
          ["Employee ID", "Full Name", "Department", "Supervisor Name", "Annual Leave Balance", "Start Date"],
          ["EMP-001", "Alex Morgan", "Finance", "Priya Shah", 18, "2019-03-04"],
          ["EMP-002", "Bea Lindqvist", "Operations", "Tom Reyes", 4, "2021-08-16"],
          ["EMP-003", "Chen Wei", "Operations", "Tom Reyes", 22, "2017-01-09"],
          ["EMP-004", "Dana Okafor", "Marketing", "Lena Brandt", 9, "2022-05-30"],
          ["EMP-005", "Eli Novak", "Finance", "Priya Shah", 12, "2024-02-12"],
        ],
      },
      {
        kind: "pdf",
        fileName: "LeavePolicy.pdf",
        lines: [
          "# Leave Policy (synthetic)",
          POLICY_HEADER,
          "All leave requests require supervisor approval.",
          "Leave requests of at least 10 days require HR approval.",
          "The days of a leave request must not exceed the annual leave balance of the employee.",
          "The number of days must be greater than 0.",
          "Each leave request must include a start date.",
        ],
      },
      {
        kind: "docx",
        fileName: "LeaveApplicationForm.docx",
        blocks: [
          { type: "heading", text: "Leave application form (synthetic)" },
          { type: "heading", text: "Leave applications", level: 2 },
          {
            type: "table",
            rows: [
              ["Application ID", "Employee ID", "Days", "Start Date", "Status"],
              ["LA-0101", "EMP-002", "3", "2026-06-01", "Submitted"],
              ["LA-0102", "EMP-003", "12", "2026-07-06", "Submitted"],
              ["LA-0103", "EMP-001", "5", "2026-08-03", "Submitted"],
              ["LA-0104", "EMP-004", "2", "2026-09-14", "Submitted"],
              ["LA-0105", "EMP-005", "7", "2026-10-05", "Submitted"],
            ],
          },
          { type: "heading", text: "Procedure", level: 2 },
          { type: "item", text: "Enter the start date and the number of days." },
          { type: "item", text: "Submit the application to your supervisor." },
        ],
      },
    ],
    laterRevisions: [],
    preload: {
      workflowEntity: "LeaveApplication",
      acceptDocumentTables: true,
      approveRules: "all",
      acknowledgeCritical: true,
      manualRules: [
        {
          statementContains: "annual leave balance of the employee",
          expression: "days <= employee.annualLeaveBalance",
          mode: "constraint",
          action: "reject",
        },
      ],
    },
  },
  {
    id: "transcripts",
    title: "University transcript management",
    summary: "Fictional transcript requests from identity check to dispatch, with staff assignments and processing reports.",
    scenario: "A registry office verifies each request, checks for holds, prepares the transcript and records when it is dispatched.",
    files: [
      {
        kind: "xlsx",
        fileName: "TranscriptRequests.xlsx",
        sheet: "Requests",
        rows: [
          ["Request ID", "Student ID", "Student Name", "Copies", "Destination", "Requested On", "Award Date"],
          ["TR-2001", "S-90001", "Example Student A", 2, "Employer", "2026-04-02", "2026-03-20"],
          ["TR-2002", "S-90002", "Example Student B", 1, "Another university", "2026-04-05", "2026-03-28"],
          ["TR-2003", "S-90003", "Example Student C", 4, "Employer", "2026-04-09", "2026-04-01"],
        ],
      },
      {
        kind: "pdf",
        fileName: "ApplicationRequirements.pdf",
        lines: [
          "# Transcript Requirements (synthetic)",
          POLICY_HEADER,
          "Each transcript request must include a signed identity form.",
          "Transcript requests of at least 3 copies require registrar approval.",
          "The records clerk verifies identity documents.",
          "Transcript requests must be submitted within 30 days of the award date.",
        ],
      },
      {
        kind: "docx",
        fileName: "TranscriptProcessingProcedure.docx",
        blocks: [
          { type: "heading", text: "Transcript processing procedure (synthetic)" },
          { type: "heading", text: "Stages", level: 2 },
          { type: "item", text: "Verify the student identity." },
          { type: "item", text: "Check for holds on the student record." },
          { type: "item", text: "Prepare the transcript." },
          { type: "item", text: "Dispatch the transcript and record the tracking number." },
          { type: "heading", text: "Staff assignments", level: 2 },
          {
            type: "table",
            rows: [
              ["Staff Member", "Role"],
              ["Registry officer A", "Identity check and holds"],
              ["Registry officer B", "Preparation and dispatch"],
            ],
          },
        ],
      },
    ],
    laterRevisions: [],
    preload: {
      workflowEntity: "Request",
      acceptDocumentTables: true,
      approveRules: "all",
      acknowledgeCritical: true,
      manualRules: [],
    },
  },
  {
    id: "procurement",
    title: "Procurement management",
    summary: "Supplier directory, department budgets and purchase requests routed by a procurement policy that can be revised and rolled back.",
    scenario: "A procurement office routes each purchase request to the approvers its policy names, checks it against the cost center budget, and moves to a revised policy when the policy changes.",
    files: [
      {
        kind: "xlsx",
        fileName: "Suppliers.xlsx",
        sheet: "Suppliers",
        rows: [
          ["Supplier ID", "Supplier Name", "Category", "Country", "Payment Terms Days"],
          ["SUP-A01", "Alder Tooling", "Tools", "Germany", 30],
          ["SUP-A02", "Birch Fasteners", "Hardware", "Sweden", 45],
          ["SUP-A03", "Cedar Packaging", "Packaging", "Spain", 30],
          ["SUP-A04", "Dune Logistics", "Services", "France", 14],
        ],
      },
      {
        kind: "csv",
        fileName: "DepartmentBudgets.csv",
        rows: [
          ["Cost Center", "Department", "Remaining"],
          ["CC-100", "Operations", "800000.00"],
          ["CC-200", "Research", "600000.00"],
          ["CC-300", "Facilities", "120000.00"],
          ["CC-400", "Training", "45000.00"],
          ["CC-500", "Logistics", "1000.00"],
          ["CC-600", "Marketing", "250000.00"],
        ],
      },
      {
        kind: "docx",
        fileName: "PurchaseRequestForm.docx",
        blocks: [
          { type: "heading", text: "Purchase request form (synthetic)" },
          { type: "p", text: "Use this form to request a purchase. Keep one request for one purchase." },
          { type: "heading", text: "Purchase requests", level: 2 },
          {
            type: "table",
            rows: [
              ["Request Number", "Description", "Cost Center", "Amount"],
              ["PR-9001", "Office chairs", "CC-100", "12500.00"],
              ["PR-9002", "Lab microscopes", "CC-200", "49999.99"],
              ["PR-9003", "Roof repair", "CC-300", "50000.00"],
              ["PR-9004", "Training courses", "CC-400", "3000.00"],
              ["PR-9005", "Marketing campaign", "CC-600", "75000.00"],
            ],
          },
          { type: "heading", text: "Procedure", level: 2 },
          { type: "item", text: "Create the purchase request." },
          { type: "item", text: "Attach the supplier quote." },
          { type: "item", text: "Route the request for approval." },
        ],
      },
      { kind: "pdf", fileName: "ProcurementPolicy-v1.pdf", lines: procurementPolicy(1) },
      { kind: "pdf", fileName: "ProcurementPolicy-v2.pdf", lines: procurementPolicy(2) },
    ],
    laterRevisions: ["ProcurementPolicy-v2.pdf"],
    preload: {
      workflowEntity: "PurchaseRequest",
      acceptDocumentTables: true,
      approveRules: "all",
      acknowledgeCritical: true,
      manualRules: [
        {
          statementContains: "remaining budget of its cost center",
          expression: "amount <= departmentBudget.remaining",
          mode: "constraint",
          action: "reject",
        },
      ],
    },
  },
  {
    id: "assets",
    title: "IT asset maintenance",
    summary: "Office equipment registers, maintenance schedules, work orders, technician assignment and due-date alerts.",
    scenario: "An IT team keeps the asset register, opens a work order when a device is due for service, assigns a technician and checks the inspection rules.",
    files: [
      {
        kind: "xlsx",
        fileName: "Assets.xlsx",
        sheet: "Assets",
        rows: [
          ["Asset Tag", "Device Type", "Location", "Assigned To", "Next Service Date", "Status", "Last Service Date"],
          ["IT-0101", "Laser printer", "Floor 1", "Reception", "2026-06-30", "In service", "2026-03-30"],
          ["IT-0102", "Office laptop", "Floor 2", "Finance team", "2026-05-15", "In service", "2026-02-10"],
          ["IT-0103", "Video projector", "Floor 3", "Meeting room 3", "2026-04-10", "Due", "2026-01-12"],
          ["IT-0104", "Network switch", "Server room", "Facilities", "2026-08-01", "In service", "2026-05-02"],
        ],
      },
      {
        kind: "pdf",
        fileName: "InspectionChecklist.pdf",
        lines: [
          "# Inspection Checklist (synthetic)",
          POLICY_HEADER,
          "Each asset must be inspected within 90 days of its last service.",
          "Work orders above 1000 require facilities manager approval.",
          "The asset tag must be unique.",
          "Each work order must include a technician name.",
        ],
      },
      {
        kind: "docx",
        fileName: "MaintenanceProcedure.docx",
        blocks: [
          { type: "heading", text: "Maintenance procedure (synthetic)" },
          { type: "heading", text: "Work orders", level: 2 },
          {
            type: "table",
            rows: [
              ["Work Order ID", "Asset Tag", "Technician", "Opened On", "Status", "Amount"],
              ["WO-3001", "IT-0103", "Technician A", "2026-04-02", "Open", "450"],
              ["WO-3002", "IT-0102", "Technician B", "2026-04-08", "Closed", "1800"],
            ],
          },
          { type: "heading", text: "Steps", level: 2 },
          { type: "item", text: "Check the asset tag against the register." },
          { type: "item", text: "Assign a technician." },
          { type: "item", text: "Record the service and close the work order." },
        ],
      },
    ],
    laterRevisions: [],
    preload: {
      workflowEntity: "WorkOrder",
      acceptDocumentTables: true,
      approveRules: "all",
      acknowledgeCritical: true,
      manualRules: [],
    },
  },
];

/** The documents to build a demo from: every file except the later revisions, which the person imports as a revision. */
export function initialFiles(demo: DemoDescription): DemoFile[] {
  return demo.files.filter((f) => !demo.laterRevisions.includes(f.fileName));
}

export const DEMO_IDS = DEMOS.map((d) => d.id);

export function demoById(id: string): DemoDescription | undefined {
  return DEMOS.find((d) => d.id === id);
}
