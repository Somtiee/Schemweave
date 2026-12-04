import { DEMO_IDS } from "./catalog";

/**
 * The one place the demo gallery reads a file over HTTP. It asks the application's own server for a static file
 * under /demo/, which holds the synthetic documents shipped with the product. It sends nothing from the workspace,
 * and the path is built only from a demo id in the catalog and a file name the caller took from the catalog, so it
 * cannot name another origin or another folder.
 */
export async function readDemoFile(demoId: string, fileName: string): Promise<Uint8Array> {
  if (!(DEMO_IDS as string[]).includes(demoId)) throw new Error(`${demoId} is not a demo`);
  if (/[\\/]/.test(fileName) || fileName.startsWith(".")) throw new Error(`${fileName} is not a demo file name`);
  const response = await fetch(`/demo/${demoId}/${encodeURIComponent(fileName)}`);
  if (!response.ok) throw new Error(`${fileName} could not be downloaded`);
  return new Uint8Array(await response.arrayBuffer());
}
