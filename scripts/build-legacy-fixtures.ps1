# Writes genuine legacy Office fixtures with the Office applications installed on this machine:
#   tests/fixtures/phase08a/legacy/Inventory97.xls   Excel 97-2003 (BIFF8), saved by Excel itself (FileFormat 56)
#   tests/fixtures/phase08a/legacy/Requests97.doc    Word 97-2003, saved by Word itself (wdFormatDocument97 = 0)
# They are not renamed XLSX or DOCX files. Every value is synthetic.
# Run each part on its own (Office automation can stall when both run in one process):
#   powershell -File scripts/build-legacy-fixtures.ps1 -Part excel
#   powershell -File scripts/build-legacy-fixtures.ps1 -Part word
param([ValidateSet("excel", "word")][string]$Part = "excel")
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$dir = Join-Path $root "tests\fixtures\phase08a\legacy"
New-Item -ItemType Directory -Force -Path $dir | Out-Null

if ($Part -eq "excel") {
$excel = New-Object -ComObject Excel.Application
$excel.Visible = $false
$excel.DisplayAlerts = $false
try {
  $wb = $excel.Workbooks.Add()
  $ws = $wb.Worksheets.Item(1)
  $ws.Name = "Stock"
  $rows = @(
    @("Item Code", "Item Name", "Quantity", "Unit Cost", "Last Counted"),
    @("ITM-101", "Synthetic towel", 240, 6.5, "2026-03-02"),
    @("ITM-102", "Synthetic mug", 36, 3.25, "2026-03-04"),
    @("ITM-103", "Synthetic shelf", 12, 48, "2026-03-09"),
    @("ITM-104", "Synthetic lamp", 75, 17.9, "2026-03-11"),
    @("ITM-105", "Synthetic hose", 9, 22.4, "2026-03-15")
  )
  $letters = "ABCDEF"
  for ($r = 0; $r -lt $rows.Count; $r++) {
    for ($c = 0; $c -lt $rows[$r].Count; $c++) {
      # Excel automation needs a range address and an explicit .NET type; a PowerShell array element is not enough.
      $cell = $ws.Range("$($letters[$c])$($r + 1)")
      $v = $rows[$r][$c]
      if ($r -gt 0 -and $c -eq 4) { $cell.NumberFormat = "yyyy-mm-dd"; $cell.Value2 = [double](([datetime]::ParseExact([string]$v, "yyyy-MM-dd", $null)).ToOADate()) }
      elseif ($v -is [string]) { $cell.Value2 = [string]$v }
      else { $cell.Value2 = [double]$v }
    }
  }
  # A formula with a cached result: the importer must read the result and never evaluate the formula.
  $ws.Range("F1").Value2 = [string]"Stock Value"
  for ($r = 2; $r -le 6; $r++) { $ws.Range("F$r").Formula = [string]"=C$r*D$r" }
  $notes = $wb.Worksheets.Add([Type]::Missing, $ws)
  $notes.Name = "Notes"
  $notes.Range("A1").Value2 = [string]"Synthetic example for verification. It describes no real organisation."
  $path = Join-Path $dir "Inventory97.xls"
  if (Test-Path $path) { Remove-Item $path }
  $wb.SaveAs($path, 56)
  $wb.Close($false)
} finally { $excel.Quit(); [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($excel) }
}

$ErrorActionPreference = "Stop"
if ($Part -eq "word") {
$ErrorActionPreference = "Stop"
$path = Join-Path $dir "Requests97.doc"
$word = New-Object -ComObject Word.Application
$word.Visible = $false
$word.DisplayAlerts = 0
$doc = $null
try {
  $doc = $word.Documents.Add()
  $doc.Content.Text = "Equipment request form (synthetic)`rSynthetic example for verification. It describes no real organisation.`rRequests above 2,000 require manager approval.`r"
  $doc.Paragraphs.Item(1).Style = -2
  $end = $doc.Paragraphs.Last.Range
  $t = $doc.Tables.Add($end, 4, 3)
  $cells = @(@("Request Number", "Item Code", "Amount"), @("RQ-1", "ITM-101", "120"), @("RQ-2", "ITM-104", "2400"), @("RQ-3", "ITM-105", "75"))
  for ($r = 0; $r -lt 4; $r++) { for ($c = 0; $c -lt 3; $c++) { $t.Cell($r + 1, $c + 1).Range.Text = [string]$cells[$r][$c] } }
  $after = $doc.Content; $after.InsertParagraphAfter(); $after.InsertAfter("Each request must include a supplier quote.")
  if (Test-Path $path) { Remove-Item $path }
  $doc.SaveAs2($path, 0)
  "saved"
} catch { "ERROR: " + $_.Exception.Message } finally {
  if ($doc) { $doc.Close([ref]0) }
  $word.Quit([ref]0)
}
}

Get-ChildItem $dir | ForEach-Object { "{0}  {1} bytes" -f $_.Name, $_.Length }
