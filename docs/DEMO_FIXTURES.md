# Demo fixtures

Every file below is synthetic. Each describes a fictional organisation, and each PDF and Word document says so in its first lines. No file contains a real person, student, employee, company or amount. `npm run check:fixtures` scans only the top-level `fixtures/` folder, so it does not cover these files. `tests/core/phase08/synthetic.test.ts` does: it reads each of the 21 files through the importer and runs the same scanner over the extracted text. It finds no email address, phone number or national identifier, and it checks that every PDF and Word document says it is synthetic. The scanner reads a money amount such as `800000.00` as a phone number, so the test leaves out cells of that exact shape and nothing else.

The files are written by `npm run gen:demo` (`scripts/build-demo-fixtures.ts`) from the descriptions in `src/lib/demos/catalog.ts`. The files in `public/demo/` are the same bytes the gallery downloads and the tests import. To change a demo, change the catalog and run `npm run gen:demo`.

| Demo | File | Type | Bytes |
|---|---|---|---|
| Inventory | `Inventory.xlsx` | spreadsheet | 6,825 |
| Inventory | `Suppliers.csv` | CSV | 229 |
| Inventory | `StockManagementPolicy.pdf` | PDF | 1,270 |
| Inventory | `PurchaseRequestForm.docx` | Word | 2,424 |
| Leave | `Employees.xlsx` | spreadsheet | 6,847 |
| Leave | `LeavePolicy.pdf` | PDF | 1,251 |
| Leave | `LeaveApplicationForm.docx` | Word | 2,419 |
| Transcripts | `TranscriptRequests.xlsx` | spreadsheet | 6,733 |
| Transcripts | `TranscriptProcessingProcedure.docx` | Word | 2,360 |
| Transcripts | `ApplicationRequirements.pdf` | PDF | 1,200 |
| Procurement | `Suppliers.xlsx` | spreadsheet | 6,729 |
| Procurement | `DepartmentBudgets.csv` | CSV | 199 |
| Procurement | `ProcurementPolicy-v1.pdf` | PDF | 1,482 |
| Procurement | `PurchaseRequestForm.docx` | Word | 2,481 |
| Procurement | `ProcurementPolicy-v2.pdf` | PDF | 1,484 |
| Assets | `Assets.xlsx` | spreadsheet | 6,838 |
| Assets | `MaintenanceProcedure.docx` | Word | 2,404 |
| Assets | `InspectionChecklist.pdf` | PDF | 1,151 |

18 files in `public/demo/`.

## Procurement: two policy versions

`ProcurementPolicy-v1.pdf` says purchase requests above 500,000 require director approval. `ProcurementPolicy-v2.pdf` says above 1,000,000. The gallery builds the application from version 1 only and lists version 2 as a later revision, because importing both at once produces two conflicting director rules in one model. You import version 2 on the history page, which is the normal revision path.

## The sixth case (verification only)

`tests/fixtures/phase08/unseen/` holds a loan case that appears in no demo, no gallery and no page of the product: `Equipment.csv` (137 bytes), `LoanPolicy.pdf` (1,150) and `LoanForm.docx` (2,326). Its description is `tests/fixtures/phase08/unseen-catalog.ts`. `tests/core/phase08/unseen.test.ts` imports the three files through the same engine entry points as the demos and runs a loan to completion by role. It has no adapter and no screen, so a pass shows the engine is generic and not tuned to the five demos.

## Starting records

When a demo is built, each data table of a spreadsheet or CSV file that belongs to an entity without a workflow is loaded as records (see `src/core/demo/seed.ts`).

| Demo | Records loaded |
|---|---|
| Inventory | 6 Product, 5 Supplier |
| Leave | 5 Employee |
| Transcripts | none (its one spreadsheet is the workflow entity) |
| Procurement | 4 Supplier, 6 DepartmentBudget |
| Assets | 4 Asset |

The example rows printed inside Word documents (purchase requests, leave applications, work orders) are not loaded. A record that belongs to a workflow has to be started through the workflow engine in the generated application.

In Assets, two of the four rows (IT-0102 and IT-0103) are more than 90 days past their last service on the date the test uses. They already break the approved inspection rule. They are loaded and counted in the gallery message as "outside an approved rule, kept as history", and the rule applies to every change made afterwards.
