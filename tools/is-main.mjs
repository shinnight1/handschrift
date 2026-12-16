// Für die Werkzeuge in tools/: Als Programm gestartet (node tools/x.mjs) statt importiert?
// Über echte Pfade vergleichen: Liegt ein Symlink im Pfad (verlinkter Arbeitsordner, macOS
// /tmp → /private/tmp), steht er so in process.argv[1], import.meta.url zeigt aber aufs Ziel.
// Ohne das tat das Werkzeug still nichts und endete mit Code 0. agent/siebwrite.mjs macht es
// genauso, bleibt aber für das ZIP ohne Import aus tools/.
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** isMain(import.meta.url): true, wenn diese Datei das gestartete Programm ist. */
export function isMain(metaUrl) {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(metaUrl));
  } catch {
    return false;
  }
}
