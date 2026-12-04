/** Copy for the public site. Every claim here is a fact about what is built, or says plainly what is not. */

export const MODULE_COPY: Array<{ name: string; title: string; text: string; route: string }> = [
  { name: "WeaveFusion", title: "Import", text: "Bring in spreadsheets, PDFs (scanned pages through OCR), Word files and CSV exports. Imported content is treated as data, never executed.", route: "/import" },
  { name: "WeaveSchema", title: "Model", text: "Entities, fields, keys and relationships proposed from your documents, then confirmed by you.", route: "/schema" },
  { name: "WeaveFlow", title: "Workflow", text: "Approvals and lifecycles as states and transitions, run by a deterministic interpreter.", route: "/workflow" },
  { name: "WeaveStudio", title: "Application", text: "Forms, tables and dashboards generated from the model, with no code to write.", route: "/studio" },
  { name: "WeaveLab", title: "Simulate", text: "Replay event sequences against a workflow and check the outcome before anything is published.", route: "/lab" },
  { name: "WeaveSync", title: "Evolve", text: "Detect what changed when a document is revised and review each candidate change.", route: "/history" },
  { name: "WeaveInsights", title: "Measure", text: "Charts and counts from the records the application collects.", route: "/analytics" },
  { name: "WeaveDeploy", title: "Publish", text: "Freeze a stable, hashed version while you keep editing the draft.", route: "/publish" },
];

export const DIFFERENTIATORS: Array<{ name: string; title: string; text: string; route: string }> = [
  { name: "WeaveTrace", title: "Every element has a source", text: "Fields and rules point back to the cell, paragraph or page they came from, and open it highlighted. A match that is only approximate is labelled as such.", route: "/trace" },
  { name: "WeaveGuard", title: "Problems found before you publish", text: "The validator rejects broken references and missing keys, and the readiness center gathers ten checks that must pass before a version is published.", route: "/guard" },
  { name: "WeavePort", title: "Your work leaves with you", text: "Export a hashed package, import it back, export everything, or delete a workspace. This works today.", route: "/port" },
];

export const FORMATS = [
  { ext: "XLSX", note: "Spreadsheets" },
  { ext: "XLS", note: "Excel 97 to 2003" },
  { ext: "CSV", note: "Exports" },
  { ext: "PDF", note: "Text or scanned (OCR)" },
  { ext: "DOCX", note: "Word documents" },
  { ext: "DOC", note: "Word 97 to 2003" },
  { ext: "JSON", note: "Structured data" },
  { ext: "TXT", note: "Plain text" },
  { ext: "MD", note: "Markdown" },
];
export const STEPS: Array<{ title: string; text: string; route: string }> = [
  { title: "Import", text: "Add the spreadsheets, policies and forms that already describe your process.", route: "/import" },
  { title: "Understand", text: "Review the entities, fields and rules that were found, each with its source.", route: "/schema" },
  { title: "Design", text: "Turn approvals into a workflow you can see, edit and validate.", route: "/workflow" },
  { title: "Simulate", text: "Run scenarios on the real engine before anyone depends on the result.", route: "/lab" },
  { title: "Publish", text: "Freeze a hashed version and keep editing the draft.", route: "/publish" },
  { title: "Evolve", text: "When a document changes, review the effect and approve it.", route: "/history" },
];
export const USE_CASES: Array<{ id: string; name: string; documents: string; result: string; image: string; alt: string }> = [
  { id: "inventory", name: "Inventory management", documents: "A stock spreadsheet, a supplier list, a stock policy and a purchase request form", result: "Product and supplier records, with approval of large purchases", image: "/marketing/usecase-inventory.jpg", alt: "The generated inventory application" },
  { id: "leave", name: "Employee leave", documents: "An employee list, a leave policy and a leave application form", result: "Leave requests checked against each balance, with supervisor and HR approval", image: "/marketing/usecase-leave.jpg", alt: "The generated employee leave application" },
  { id: "transcripts", name: "University transcripts", documents: "A request spreadsheet, a processing procedure and application requirements", result: "Transcript requests from identity check to dispatch", image: "/marketing/usecase-transcripts.jpg", alt: "The generated transcript request application" },
  { id: "procurement", name: "Procurement approvals", documents: "A supplier list, department budgets and two versions of a procurement policy", result: "Purchase requests that route by amount, are checked against a budget, and re-route when the policy changes", image: "/marketing/usecase-procurement.jpg", alt: "The generated procurement application" },
  { id: "assets", name: "IT asset maintenance", documents: "An asset register, a maintenance procedure and an inspection checklist", result: "Work orders for equipment due for service, with technician and approval rules", image: "/marketing/usecase-assets.jpg", alt: "The generated IT asset maintenance application" },
];

export const PRIVACY_FACTS: Array<{ title: string; text: string }> = [
  { title: "Stored on your device", text: "Projects live in your browser's IndexedDB. There is no account and no server-side storage." },
  { title: "No outgoing requests", text: "The app calls no external service. The Content-Security-Policy only allows the page's own origin, and the OCR engine is served from the same origin." },
  { title: "Every rule has a source", text: "Rules point back to the sentence or table cell they came from. A person approves each one before it is enforced." },
  { title: "Your work leaves with you", text: "Export a hashed bundle, or one file with every workspace. Protect a bundle with a password (AES-256-GCM). A lost password cannot be recovered by anyone." },
  { title: "Delete on your terms", text: "Deleting a workspace needs its typed name, shows the record count first and restores everything if it fails." },
  { title: "Plain about limits", text: "Data is not encrypted at rest in the browser, and cloud sync is not built. Export a backup, because clearing site data deletes projects." },
];

export const FAQS: Array<{ q: string; a: string }> = [
  { q: "What works today?", a: "Import of nine file formats including scanned PDFs, schema inference, rule extraction with review, a visual workflow builder, simulation, generated applications you can publish and run, analytics and saved reports, document revisions with impact analysis, merge and rollback, and encrypted export and import. The modules list shows each module with its real status. Hosted sign-in, cloud sync and the optional semantic extension are not built." },
  { q: "Can I import my spreadsheets and PDFs now?", a: "Yes. Spreadsheets (XLSX, XLS), CSV, Word (DOCX, DOC), PDF, text, Markdown and JSON files are read in your browser. A scanned PDF page is read with OCR, which supports English printed text and not handwriting. On the new-project page, Build from your own documents proposes a data model, rules and a workflow and shows them before it saves anything." },
  { q: "Where is my data stored?", a: "In your browser, on your device. Nothing is uploaded. Export a backup from Data and privacy, because clearing site data deletes projects." },
  { q: "Does it use AI?", a: "No. The engine is deterministic: the same inputs give the same outputs. There is no model call anywhere in this version, and OCR runs locally." },
  { q: "How are business rules written?", a: "In a small safe expression language, for example amount > 10000 and not isEmpty(approver), or with a visual condition builder. It is parsed and evaluated by SCHEMWEAVE's own code and never runs as JavaScript." },
  { q: "Is there a demo?", a: "Yes. The demo page runs the real validator and workflow interpreter on a built-in synthetic sample. The new-project page builds five complete demo applications from synthetic documents, each labelled as a preloaded configuration." },
  { q: "What does it cost?", a: "Nothing is charged. The project is open source under the MIT license, and every feature that exists runs locally." },
  { q: "Is this a finished product?", a: "No. It is an early build that runs only in your browser, with no sign-in and no sharing between people. Each module shows its real status, taken from the project's feature matrix." },
];

export const DOCS_INDEX: Array<{ file: string; title: string; text: string }> = [
  { file: "PRODUCT_VISION.md", title: "Product vision", text: "Purpose, principles and the state of the project." },
  { file: "ARCHITECTURE.md", title: "Architecture", text: "Runtime shape, layering, decisions and trade-offs." },
  { file: "WEAVESPEC.md", title: "WeaveSpec reference", text: "Document model, expression language grammar, actions and every code." },
  { file: "DATA_MODEL.md", title: "Data model", text: "IndexedDB tables, package format and the feature matrix." },
  { file: "SECURITY_MODEL.md", title: "Security model", text: "Where data lives and the threat model." },
  { file: "DESIGN_SYSTEM.md", title: "Design system", text: "Brand, tokens, components and accessibility rules." },
  { file: "TESTING_STRATEGY.md", title: "Testing strategy", text: "How each requirement is checked." },
  { file: "FEATURE_MATRIX.md", title: "Feature matrix", text: "The single source of truth for what is built." },
  { file: "DEPLOYMENT.md", title: "Deployment", text: "Vercel steps for the project owner." },
  { file: "HANDOFF.md", title: "Handoff", text: "Verified results, risks and next steps." },
];
