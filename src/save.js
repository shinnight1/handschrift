// Dateien an die Person geben: auf Touch-Geräten über das Teilen-Menü (dort
// steht GoodNotes zur Wahl), sonst als normaler Download. Mehrere Dateien zum
// Herunterladen kommen als ein ZIP (R10): Browser fragen sonst ab der zweiten
// Datei nach, ob die Seite mehrere Downloads darf.

import { tr } from './i18n.js?v=d880ea4e';
import { ZipWriter } from './goodnotes/zip.js?v=16c5f55f';

const MIME = {
  pdf: 'application/pdf',
  json: 'application/json',
  goodnotes: 'application/octet-stream',
  zip: 'application/zip',
  svg: 'image/svg+xml',
  png: 'image/png',
};

const isTouch = () => matchMedia('(pointer: coarse)').matches;
const typeOf = (name) => MIME[name.split('.').pop()] ?? 'application/octet-stream';

// Ob das Teilen-Menü Dateien dieser Art nimmt (R10). Android lässt etwa keine .goodnotes-Dateien
// zu (application/octet-stream), dann kommt ein Download, und der Hinweis unter dem Knopf soll
// das sagen. Gefragt wird vorab mit einer kleinen Datei. touch: false fragt auch am Rechner
// („Als Bild teilen“, R39: Safari am Mac und Chrome unter Windows teilen auch dort).
function canShareFiles(ext = 'goodnotes', { touch = true } = {}) {
  if ((touch && !isTouch()) || !navigator.canShare) return false;
  try {
    return navigator.canShare({ files: [new File([new Uint8Array(1)], `x.${ext}`, { type: MIME[ext] ?? 'application/octet-stream' })] });
  } catch {
    return false;
  }
}

// Datum im ZIP (DOS-Format): heute, damit Entpacker nicht 1980 anzeigen.
function dosDate(now = new Date()) {
  return ((Math.max(1980, now.getFullYear()) - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
}

// Mehrere Dateien in ein ZIP (ohne Kompression wie die GoodNotes-Dateien selbst).
function zipFiles(list) {
  const zip = new ZipWriter({ dosDate: dosDate() });
  for (const { name, bytes } of list) zip.add(name, bytes);
  return zip.finish();
}

function download(file) {
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

// list: [{name, bytes}]. Liefert 'shared', 'downloaded' oder 'zipped' (mehrere Dateien in einem
// ZIP namens zip + '.zip'), wirft {code: 'declined'} beim Abbrechen. Alle Dateien gehen in einem
// Teilen-Menü raus: ein zweites ohne neuen Tipp lässt der Browser nicht zu. share: ob das
// Teilen-Menü aufgehen soll, sonst Download (vorgegeben: auf Touch-Geräten).
async function saveFiles(list, { zip = null, share = isTouch() } = {}) {
  const files = list.map(({ name, bytes }) => new File([bytes], name, { type: typeOf(name) }));
  if (share && navigator.canShare?.({ files })) {
    try {
      await navigator.share({ files });
      return 'shared';
    } catch (e) {
      if (e?.name === 'AbortError') throw { code: 'declined', message: tr('Abgebrochen.') };
      // sonst normal herunterladen
    }
  }
  if (files.length > 1 && zip) {
    download(new File([zipFiles(list)], `${zip}.zip`, { type: MIME.zip }));
    return 'zipped';
  }
  for (const file of files) download(file);
  return 'downloaded';
}

const saveFile = (filename, bytes) => saveFiles([{ name: filename, bytes }]);

// Liest eine vom Nutzer gewählte Datei als Text.
function readFileText(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsText(file);
  });
}

export { isTouch, canShareFiles, zipFiles, saveFile, saveFiles, readFileText };
