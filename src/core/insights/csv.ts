/**
 * CSV for exports (RFC 4180: comma separated, CRLF line ends, quotes doubled). A cell that a spreadsheet would read as
 * a formula (starts with =, +, - or @, or with a tab or carriage return) is prefixed with an apostrophe, unless it is a
 * plain number, so an exported record cannot run a formula when the file is opened.
 */
const PLAIN_NUMBER = /^[+-]?\d+(?:\.\d+)?$/;

export function csvCell(text: string): string {
  let cell = text;
  if (/^[=+\-@\t\r]/.test(cell) && !PLAIN_NUMBER.test(cell)) cell = `'${cell}`;
  return /[",\r\n]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell;
}

export function toCsv(header: readonly string[], rows: ReadonlyArray<readonly string[]>): string {
  return [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}
