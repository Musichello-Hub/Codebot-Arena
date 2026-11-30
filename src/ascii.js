// Text "images" for terminal and browser views: { cols, rows, ch: string[], col: number[], palette: string[] }.
// ch has one character per cell (row-major); col[k] indexes palette (hex colors), -1 = default color.

// nearest color in the xterm 256-color cube
const ansi256 = hex => {
  const v = [1, 3, 5].map(k => Math.round((parseInt(hex.slice(k, k + 2), 16) / 255) * 5));
  return 16 + 36 * v[0] + 6 * v[1] + v[2];
};

function runs(img, emit) {
  const lines = [];
  for (let y = 0; y < img.rows; y++) {
    let line = '', text = '', cur = -1;
    for (let x = 0; x < img.cols; x++) {
      const k = y * img.cols + x, c = img.ch[k] === ' ' ? cur : img.col[k]; // spaces never break a run
      if (c !== cur) { line += emit(text, cur); text = ''; cur = c; }
      text += img.ch[k];
    }
    lines.push(line + emit(text, cur));
  }
  return lines;
}

export function toAnsi(img, dim = 240) {
  const codes = img.palette.map(ansi256);
  return runs(img, (t, c) => (t ? `\x1b[38;5;${c < 0 ? dim : codes[c]}m${t}` : '')).map(l => `${l}\x1b[0m`).join('\n');
}

const esc = t => t.replace(/[&<>]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[ch]);
export function toHtml(img) {
  return runs(img, (t, c) => (!t ? '' : c < 0 ? esc(t) : `<span style="color:${img.palette[c]}">${esc(t)}</span>`)).join('\n');
}
