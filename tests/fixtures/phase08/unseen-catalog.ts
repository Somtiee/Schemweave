import type { DemoFile } from "../../../src/lib/demos/catalog";

/**
 * A sixth synthetic business use case, used only by the automated verification. It has no page, no adapter and no
 * demo entry: its documents go through the same import, factory and engine as any user's documents. The statements
 * were written for the rule patterns, not for this product, and say nothing about any real organisation.
 */
export const UNSEEN_USE_CASE: {
  id: string;
  title: string;
  files: DemoFile[];
  workflowEntity: string;
} = {
  id: "unseen-library-loans",
  title: "Library equipment loans (verification only)",
  workflowEntity: "Loan",
  files: [
    {
      kind: "csv",
      fileName: "Equipment.csv",
      rows: [
        ["Equipment Code", "Item Name", "Category", "Available"],
        ["EQ-01", "Field recorder", "Audio", "2"],
        ["EQ-02", "Document camera", "Video", "1"],
        ["EQ-03", "Laptop cart", "Computing", "0"],
      ],
    },
    {
      kind: "pdf",
      fileName: "LoanPolicy.pdf",
      lines: [
        "# Equipment Loan Policy (synthetic)",
        "Synthetic example for verification. It describes no real organisation.",
        "All equipment loans require librarian approval.",
        "Equipment loans above 3 days require supervisor approval.",
        "The loan period must be greater than 0.",
        "Each equipment loan must include a borrower card check.",
      ],
    },
    {
      kind: "docx",
      fileName: "LoanForm.docx",
      blocks: [
        { type: "heading", text: "Equipment loan form (synthetic)" },
        { type: "heading", text: "Loans", level: 2 },
        {
          type: "table",
          rows: [
            ["Loan Number", "Equipment Code", "Loan Period", "Borrower"],
            ["LN-1", "EQ-01", "2", "Borrower A"],
            ["LN-2", "EQ-02", "5", "Borrower B"],
          ],
        },
        { type: "heading", text: "Procedure", level: 2 },
        { type: "item", text: "Check the borrower card." },
        { type: "item", text: "Record the loan period." },
        { type: "item", text: "Hand over the equipment." },
      ],
    },
  ],
};
