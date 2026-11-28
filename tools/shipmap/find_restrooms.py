"""Find restroom (person) symbols on deck-plan SVGs by the shape of their glyphs.
Prints candidates in ship metres: python tools/shipmap/find_restrooms.py <svg_dir> <ship_code> <ship_length_m> <out.json>"""
import sys, os, json, re
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from shipframe import load_decks, launch, Frame
from playwright.sync_api import sync_playwright
JS = r'''() => {
  const sym = document.getElementById('SYMBOLS_AND_VENUES') || document.getElementById('VENUES_AND_SYMBOLS');
  const out = [];
  const walk = el => { for (const c of el.children) {
     if (c.tagName === 'g') { walk(c); continue; }
     const b = c.getBBox(); const d = (c.getAttribute('d')||'') + (c.getAttribute('points')||'');
     out.push([b.x, b.y, b.width, b.height, c.tagName, d.length, c.getAttribute('fill')||getComputedStyle(c).fill]); } };
  if (sym) walk(sym);
  return out;
}'''
def main(svg_dir, ship, length):
    decks = load_decks(svg_dir); F = Frame(decks, length, ship)
    res = {}
    with sync_playwright() as p:
        b = launch(p); pg = b.new_page()
        for d in sorted(decks):
            svg = decks[d]
            pg.set_content('<html><body>' + svg[svg.find('<svg'):] + '</body></html>')
            res[d] = [[F.A(d, y + h / 2), F.X(d, x + w / 2), w * F.mpu(d), h * F.mpu(d), t, n, f]
                      for x, y, w, h, t, n, f in pg.evaluate(JS)]
        b.close()
    return res
if __name__ == '__main__':
    r = main(sys.argv[1], sys.argv[2], float(sys.argv[3]))
    json.dump(r, open(sys.argv[4], 'w'))
