// Ein Zeitfenster für alles, was sich auf einer Seite von selbst bewegt: das Funkeln des Himmels
// (sky.js), das Beispiel im Blatt (sheet.js), der Radierer (eraser.js) und das Einblenden
// (glass.js). Jede Bewegung allein bleibt unter 5 s; liefen sie aber versetzt nacheinander, bewegte
// sich die Seite länger (WCAG 2.2.2, G05). Darum beginnt das Fenster mit der ersten dieser
// Bewegungen und endet 4,5 s später, was danach startet, bekommt nur den Rest. Kommen etwa die
// Schriften spät, funkelt der Himmel kürzer oder gar nicht.
//
// Was nach einer Handlung startet (Scrollen, Tippen, Klicken, Taste), ist Antwort darauf und
// bekommt ein neues Fenster.

const WINDOW_MS = 4500;
let start = null;
let acted = false;

for (const type of ['scroll', 'wheel', 'pointerdown', 'keydown']) {
  addEventListener(type, () => { acted = true; }, { capture: true, passive: true });
}

/** Meldet eine Bewegung an, die jetzt startet; gibt zurück, wie viele ms sie dauern darf. */
export function motionLeft() {
  const now = performance.now();
  if (start === null || acted) {
    start = now;
    acted = false;
  }
  return Math.max(0, start + WINDOW_MS - now);
}
